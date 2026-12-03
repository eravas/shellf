#!/bin/sh
# Tests scripts/notify-handover and scripts/notify-undo in a sandbox: a throwaway HOME, and
# stubs for every outside command, so nothing reaches the real session.
#   tests/scripts/notify-handover.sh     Exit 0 = pass, 1 = a check failed, 2 = setup error.
#   KEEP=1 ...                           Keep the sandbox and print its path.
# Stubs (in $T/bin, first on PATH), all reading the same small world in $T/sys:
#   systemctl  unit state as files (mako.service.active/.masked; shellf.pid, bumped by restart)
#   busctl     the owner of org.freedesktop.Notifications: mako if it runs, else shellf if
#              its server is on (not "enabled": false in the config, not an old build)
#   qs         `ipc … dump`: notifications and polkit contracts derived from the same world
#   notify-send records its arguments
set -u
SRC=$(cd "$(dirname "$0")/../.." && pwd)
T=$(mktemp -d "${TMPDIR:-/tmp}/shellf-notify-test.XXXXXX") || exit 2
cleanup() { if [ "${KEEP:-0}" = 1 ]; then echo "sandbox kept: $T"; else rm -rf "$T"; fi; }
trap cleanup EXIT

fail=0; n=0
ok()  { n=$((n + 1)); printf 'ok   %s\n' "$1"; }
bad() { n=$((n + 1)); fail=1; printf 'FAIL %s\n' "$1"; [ -n "${2:-}" ] && printf '     %s\n' "$2"; }
check() { if eval "$2"; then ok "$1"; else bad "$1" "condition: $2"; fi; }

mkdir -p "$T/bin" "$T/sys" "$T/run" || exit 2
cat > "$T/bin/world" <<'EOF'
#!/bin/sh
# Who owns the name: "mako", "shellf" or "".
D=$SANDBOX/sys
if [ -f "$D/mako.service.active" ]; then echo mako
elif [ -f "$D/shellf.service.active" ] && [ ! -f "$D/old-build" ] && ! python3 -I -c '
import json, sys
try: c = json.load(open(sys.argv[1]))
except Exception: sys.exit(1)
sys.exit(0 if (c.get("notifications") or {}).get("enabled") is False else 1)' "$HOME/.config/shellf/config.json"; then echo shellf
fi
EOF
cat > "$T/bin/systemctl" <<'EOF'
#!/bin/sh
[ "$1" = --user ] && shift
D=$SANDBOX/sys
last() { eval echo "\${$#}"; }
u=$(last "$@")
case "$1" in
    show) case "$3" in
              LoadState) if [ -f "$D/$u.masked" ]; then echo masked; else echo loaded; fi ;;
              MainPID) [ -f "$D/$u.active" ] && cat "$D/shellf.pid" || echo 0 ;;
          esac ;;
    is-active) if [ -f "$D/$u.active" ]; then echo active; else echo inactive; exit 3; fi ;;
    is-enabled) if [ -f "$D/$u.masked" ]; then echo masked; else echo static; fi ;;
    mask) touch "$D/$u.masked" ;;
    unmask) rm -f "$D/$u.masked" ;;
    stop) rm -f "$D/$u.active" ;;
    start) [ -f "$D/$u.masked" ] && exit 1; touch "$D/$u.active" ;;
    restart) echo $(( $(cat "$D/shellf.pid") + 1 )) > "$D/shellf.pid"; echo restart >> "$D/calls" ;;
    daemon-reload) ;;
    *) exit 1 ;;
esac
EOF
cat > "$T/bin/busctl" <<'EOF'
#!/bin/sh
case $(world) in
    mako) printf 'PID=834\nComm=mako\n' ;;
    shellf) printf 'PID=%s\nComm=qs\n' "$(cat "$SANDBOX/sys/shellf.pid")" ;;
    *) echo "Failed to get credentials: no owner" >&2; exit 1 ;;
esac
EOF
cat > "$T/bin/qs" <<'EOF'
#!/bin/sh
# qs ipc --pid P call shellf dump
D=$SANDBOX/sys
[ "$3" = "$(cat "$D/shellf.pid")" ] && [ -f "$D/shellf.service.active" ] || { echo "No instance found for pid $3"; exit 1; }
if [ -f "$D/old-build" ]; then echo '{"clock": {"state": "ok"}}'; exit 0; fi
case $(world) in
    shellf) s=ok ;;
    mako) s=unavailable ;;
    *) s=off ;;
esac
python3 -I -c 'import json,sys; c=json.load(open(sys.argv[2])) if sys.argv[2] else {}
off = (c.get("notifications") or {}).get("enabled") is False
print(json.dumps({"notifications": {"state": "off" if off else sys.argv[1]}, "polkit": {"state": "idle"}}))' \
    "$s" "$( [ -f "$HOME/.config/shellf/config.json" ] && echo "$HOME/.config/shellf/config.json")" 2>/dev/null ||
    printf '{"notifications": {"state": "%s"}, "polkit": {"state": "idle"}}\n' "$s"
EOF
printf '#!/bin/sh\necho "$*" >> "$SANDBOX/sys/notify-send"\n' > "$T/bin/notify-send"
chmod +x "$T/bin/"*

H=$T/home
setup_world() {  # $1: mako state "active"/"inactive", $2: "masked"/"", $3: config text or ""
    rm -rf "$H" "$T/sys"; mkdir -p "$H/.config/shellf" "$T/sys" || exit 2
    echo 4242 > "$T/sys/shellf.pid"; touch "$T/sys/shellf.service.active"
    [ "$1" = active ] && touch "$T/sys/mako.service.active"
    [ "$2" = masked ] && touch "$T/sys/mako.service.masked"
    [ -n "$3" ] && printf '%s\n' "$3" > "$H/.config/shellf/config.json"
    return 0
}
run() {
    env -i PATH="$T/bin:/usr/bin:/bin" HOME="$H" SANDBOX="$T" XDG_STATE_HOME="$H/.local/state" \
        XDG_RUNTIME_DIR="$T/run" sh "$@"
}
owner() { SANDBOX=$T HOME=$H PATH="$T/bin:$PATH" "$T/bin/world"; }
cfg() { python3 -I -c 'import json,sys; print(json.dumps(json.load(open(sys.argv[1])), sort_keys=True))' "$H/.config/shellf/config.json"; }

[ "$(env -i PATH="$T/bin:/usr/bin:/bin" sh -c 'command -v systemctl; command -v busctl; command -v qs')" = \
  "$T/bin/systemctl
$T/bin/busctl
$T/bin/qs" ] || { echo "setup: stubs don't shadow the real tools"; exit 2; }

# ---- An old build (no notification server): refused, nothing changed.
setup_world active "" ""; touch "$T/sys/old-build"
out=$(run "$SRC/scripts/notify-handover" 2>&1); rc=$?
check "old build: refused (exit 2), says promote first" '[ $rc = 2 ] && echo "$out" | grep -q "promote Stage 5"'
check "old build: mako untouched, no marker" '[ -f "$T/sys/mako.service.active" ] && [ ! -f "$T/sys/mako.service.masked" ] && [ ! -e "$H/.local/state/shellf/notify-handover-active" ]'

# ---- Handover, with a config file, then undo.
setup_world active "" '{"bar": {"edge": "right"}, "notifications": {"dnd": true}}'
before=$(cfg)
check "standby before: mako owns the name" '[ "$(owner)" = mako ]'
out=$(run "$SRC/scripts/notify-handover" 2>&1); rc=$?
check "handover exits 0" '[ $rc = 0 ] || { echo "$out"; false; }'
BK=$(cat "$H/.local/state/shellf/notify-handover-active" 2>/dev/null)
check "handover: mako masked and stopped; shellf owns the name" '[ -f "$T/sys/mako.service.masked" ] && [ ! -f "$T/sys/mako.service.active" ] && [ "$(owner)" = shellf ]'
check "handover: backup has the state, the config and the undo" 'grep -qx "MAKO_ACTIVE=active" "$BK/state" && cmp -s "$BK/config.json" "$H/.config/shellf/config.json" && [ -f "$BK/notify-undo" ]'
check "handover: config untouched, no restart" '[ "$(cfg)" = "$before" ] && [ ! -f "$T/sys/calls" ]'
check "handover: a confirmation notification" 'grep -q "Notifications: shellf" "$T/sys/notify-send"'
out=$(run "$SRC/scripts/notify-handover" 2>&1); rc=$?
check "handover twice: refused (exit 2)" '[ $rc = 2 ] && echo "$out" | grep -q "already active"'

echo '{"bar": {"edge": "left"}, "notifications": {"dnd": true}}' > "$H/.config/shellf/config.json"   # edited meanwhile
out=$(run "$H/.local/state/shellf/notify-undo" 2>&1); rc=$?
check "undo exits 0" '[ $rc = 0 ] || { echo "$out"; false; }'
check "undo: mako unmasked, running, owns the name" '[ ! -f "$T/sys/mako.service.masked" ] && [ -f "$T/sys/mako.service.active" ] && [ "$(owner)" = mako ]'
check "undo: one restart of shellf" '[ "$(grep -c restart "$T/sys/calls")" = 1 ]'
check "undo: notifications.enabled false, other keys kept (incl. the later edit)" \
    '[ "$(cfg)" = "{\"bar\": {\"edge\": \"left\"}, \"notifications\": {\"dnd\": true, \"enabled\": false}}" ]'
check "undo: the post-handover edit kept in changed-since" 'grep -q left "$BK/changed-since/config.json"'
check "undo: reports polkit back and notifications off" 'echo "$out" | grep -q "polkit agent is registered again" && echo "$out" | grep -q "notification server off"'
check "undo: marker removed" '[ ! -e "$H/.local/state/shellf/notify-handover-active" ]'
out=$(run "$SRC/scripts/notify-handover" 2>&1); rc=$?
check "handover after undo: refused while the server is off, says how" '[ $rc = 2 ] && echo "$out" | grep -q "enabled false"'

# ---- No config file, mako not started yet (D-Bus activated): undo creates the file and
# leaves mako to activation.
setup_world inactive "" ""
out=$(run "$SRC/scripts/notify-handover" 2>&1); rc=$?
check "no config, mako idle: handover exits 0, shellf owns the name" '[ $rc = 0 ] && [ "$(owner)" = shellf ] || { echo "$out"; false; }'
out=$(run "$H/.local/state/shellf/notify-undo" 2>&1); rc=$?
check "no config: undo exits 0, creates {notifications: {enabled: false}}" '[ $rc = 0 ] && [ "$(cfg)" = "{\"notifications\": {\"enabled\": false}}" ] || { echo "$out"; false; }'
check "no config: mako not started (it wasn't running), unmasked, nobody owns the name" \
    '[ ! -f "$T/sys/mako.service.active" ] && [ ! -f "$T/sys/mako.service.masked" ] && [ -z "$(owner)" ] && echo "$out" | grep -q "starts on the first notification"'

# ---- A config file that doesn't parse: undo stops before the restart and says so.
setup_world active "" '{"bar": '
run "$SRC/scripts/notify-handover" >/dev/null 2>&1
out=$(run "$H/.local/state/shellf/notify-undo" 2>&1); rc=$?
check "broken config: undo exits 1, mako unmasked, no restart, file untouched" \
    '[ $rc = 1 ] && [ ! -f "$T/sys/mako.service.masked" ] && [ ! -f "$T/sys/calls" ] && [ "$(cat "$H/.config/shellf/config.json")" = "{\"bar\": " ]'
check "broken config: the marker stays (the undo isn't finished)" '[ -e "$H/.local/state/shellf/notify-handover-active" ]'

# ---- Nothing to undo.
setup_world active "" ""
out=$(run "$SRC/scripts/notify-undo" 2>&1); rc=$?
check "nothing to undo: exit 2" '[ $rc = 2 ]'

echo "$n checks, $([ $fail = 0 ] && echo pass || echo FAIL)"
exit $fail
