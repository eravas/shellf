#!/bin/sh
# Tests scripts/lock-cmd, lock-handover and lock-undo in a sandbox HOME with stubs: never the
# real hypridle.conf, hypridle, shellf or swaylock.
#   tests/scripts/lock-handover.sh      Exit 0 = pass, 1 = a check failed, 2 = setup error.
# Stubs (first on PATH): qs (answers from $T/lockcheck and $T/lockreply; hangs while $T/qs-hang
# exists), systemctl (shellf active, MainPID 4242), pkill/pgrep/setsid/systemd-run (a fake
# hypridle: "running" while $T/hypridle-running exists; systemd-run won't start it while
# $T/hypridle-fails exists), swaylock (present unless removed).
set -u
SRC=$(cd "$(dirname "$0")/../.." && pwd)
T=$(mktemp -d "${TMPDIR:-/tmp}/shellf-lock-handover.XXXXXX") || exit 2
trap 'rm -rf "$T"' EXIT
export HOME="$T/home" XDG_STATE_HOME="$T/home/.local/state" XDG_CONFIG_HOME="$T/home/.config"
export SHELLF_LIVE="$T/live" XDG_RUNTIME_DIR="$T/run"
mkdir -p "$T/bin" "$XDG_CONFIG_HOME/hypr" "$SHELLF_LIVE/scripts" "$XDG_RUNTIME_DIR"
cp "$SRC/scripts/lock-cmd" "$SHELLF_LIVE/scripts/"
stub() { printf '#!/bin/sh\n%s\n' "$2" > "$T/bin/$1"; chmod +x "$T/bin/$1"; }
stub qs "echo \"qs \$*\" >> $T/calls.log; while [ -f $T/qs-hang ]; do sleep 0.1; done
case \"\$*\" in *lockCheck*) cat $T/lockcheck 2>/dev/null ;; *'call shellf lock'*) cat $T/lockreply 2>/dev/null ;; esac"
stub systemctl "case \"\$*\" in *is-active*) exit 0 ;; *MainPID*) echo 4242 ;; esac"
stub pkill "echo \"pkill \$*\" >> $T/calls.log; rm -f $T/hypridle-running"
stub pgrep "[ -f $T/hypridle-running ]"
stub setsid "[ \"\$1\" = -f ] && shift; exec \"\$@\""
stub systemd-run "echo \"systemd-run \$*\" >> $T/calls.log; [ -f $T/hypridle-fails ] || : > $T/hypridle-running"
stub swaylock "exit 0"
export PATH="$T/bin:$PATH"
CONF=$XDG_CONFIG_HOME/hypr/hypridle.conf
cat > "$CONF" <<'EOF'
general {
    lock_cmd = pidof swaylock || swaylock --daemonize          # the old one
    before_sleep_cmd = loginctl lock-session
    inhibit_sleep = 3
}
listener {
    timeout = 300
    on-timeout = loginctl lock-session
}
EOF
cp "$CONF" "$T/original.conf"
: > "$T/hypridle-running"
STATE=$XDG_STATE_HOME/shellf

fail=0; n=0
ok()  { n=$((n + 1)); printf 'ok   %s\n' "$1"; }
bad() { n=$((n + 1)); fail=1; printf 'FAIL %s\n' "$1"; [ -n "${2:-}" ] && printf '     %s\n' "$2"; }
expect() {
    name=$1 want=$2 pat=$3; shift 4
    out=$("$@" 2>&1); got=$?
    if [ "$got" = "$want" ] && { [ -z "$pat" ] || printf '%s' "$out" | grep -qE "$pat"; }; then ok "$name"
    else bad "$name" "exit $got (want $want), output: $(printf '%s' "$out" | tr '\n' ' ')"; fi
}
check() { if eval "$2"; then ok "$1"; else bad "$1" "condition: $2"; fi; }

# ---- lock-cmd
LC="$SHELLF_LIVE/scripts/lock-cmd"
# lock-cmd waits for the confirmed marker (Stage 10e; its timing is in tests/model/lock-cmd.test.mjs).
mkdir -p "$XDG_RUNTIME_DIR/shellf"; echo locked > "$XDG_RUNTIME_DIR/shellf/locked"
echo locking > "$T/lockreply";  expect "lock-cmd: shellf locking, confirmed -> 0"  0 "" -- sh "$LC"
echo already > "$T/lockreply";  expect "lock-cmd: already locked -> 0"  0 "" -- sh "$LC"
echo locking > "$XDG_RUNTIME_DIR/shellf/locked"
echo locking > "$T/lockreply";  expect "lock-cmd: never confirmed -> 1"  1 "not confirmed within 300 ms" -- env SHELLF_LOCK_TIMEOUT_MS=300 sh "$LC"
rm -f "$XDG_RUNTIME_DIR/shellf/locked"
echo "refused: PAM service login not readable" > "$T/lockreply"; expect "lock-cmd: refused -> 1 (swaylock runs)" 1 "" -- sh "$LC"
rm -f "$T/lockreply";           expect "lock-cmd: no answer -> 1"       1 "" -- sh "$LC"
: > "$T/qs-hang"; s=$(date +%s)
expect "lock-cmd: hung shellf -> 1"     1 "" -- sh "$LC"
check  "lock-cmd: …within about 1 s"     '[ $(( $(date +%s) - s )) -le 2 ]'
rm -f "$T/qs-hang"

# ---- handover refusals: nothing changes
echo "PAM service login not readable in /etc/pam.d" > "$T/lockcheck"
expect "handover: shellf can't lock -> 2"  2 "can't lock: PAM service" -- "$SRC/scripts/lock-handover"
echo ready > "$T/lockcheck"
# No swaylock anywhere on PATH: the stubs plus only the real tools the preconditions use.
mv "$T/bin/swaylock" "$T/swaylock.off"
mkdir -p "$T/min"
for t in sh dirname date timeout grep cat id; do ln -sf "$(command -v $t)" "$T/min/$t"; done
expect "handover: no swaylock -> 2"        2 "swaylock is not installed" -- env PATH="$T/bin:$T/min" "$SRC/scripts/lock-handover"
mv "$T/swaylock.off" "$T/bin/swaylock"
printf '    lock_cmd = x\n' >> "$CONF"
expect "handover: two lock_cmd lines -> 2" 2 "2 lock_cmd lines" -- "$SRC/scripts/lock-handover"
cp "$T/original.conf" "$CONF"
check  "refusals: config untouched, no backup, no restart" 'cmp -s "$CONF" "$T/original.conf" && [ ! -e "$STATE/lock-backup" ] && ! grep -q pkill "$T/calls.log"'

# ---- handover
expect "handover: -> 0"                    0 "2/2 hypridle restarted" -- "$SRC/scripts/lock-handover"
check  "handover: only the lock_cmd line changed" '[ "$(grep -vF scripts/lock-cmd "$CONF")" = "$(grep -vE "^\s*lock_cmd\s*=" "$T/original.conf")" ]'
check  "handover: the new line runs lock-cmd, swaylock as fallback" 'grep -qE "^\s*lock_cmd = sh ~/.local/share/shellf-live/scripts/lock-cmd \|\| pidof swaylock \|\| swaylock --daemonize" "$CONF"'
check  "handover: backup is the original; undo copy in place" 'cmp -s "$(cat "$STATE/lock-handover-active")/hypridle.conf" "$T/original.conf" && [ -x "$STATE/lock-undo" ] || [ -f "$STATE/lock-undo" ]'
check  "handover: hypridle restarted in its own scope" 'grep -q "^pkill -x hypridle" "$T/calls.log" && grep -q "^systemd-run --user --scope --slice=app.slice --unit=app-hypridle-" "$T/calls.log" && [ -f "$T/hypridle-running" ]'
expect "handover: again -> 2"              2 "already active" -- "$SRC/scripts/lock-handover"

# ---- undo
expect "undo: -> 0"                        0 "swaylock is the locker again" -- sh "$STATE/lock-undo"
check  "undo: config identical to the original, marker gone" 'cmp -s "$CONF" "$T/original.conf" && [ ! -e "$STATE/lock-handover-active" ]'
expect "undo: again -> 2"                  2 "nothing to undo" -- sh "$STATE/lock-undo"

# ---- edits after the handover are kept aside
"$SRC/scripts/lock-handover" >/dev/null 2>&1
sed -i 's/timeout = 300/timeout = 600/' "$CONF"
expect "undo after an edit: -> 0, says so" 0 "changed-since" -- sh "$STATE/lock-undo"
check  "undo after an edit: original back, edited copy kept" 'cmp -s "$CONF" "$T/original.conf" && grep -q "timeout = 600" "$(ls -d "$STATE"/lock-backup/*/changed-since | tail -1)/hypridle.conf"'

# ---- hypridle won't start: the automatic undo puts the config back first, then can't start
# hypridle either, and says so (exit 3); once hypridle can start, lock-undo finishes.
: > "$T/hypridle-fails"
expect "handover: hypridle fails -> 3, says what to do" 3 "undo failed too" -- "$SRC/scripts/lock-handover"
check  "handover failure: the original config is back anyway" 'cmp -s "$CONF" "$T/original.conf"'
rm -f "$T/hypridle-fails"
expect "…then lock-undo finishes -> 0"     0 "swaylock is the locker again" -- sh "$STATE/lock-undo"
check  "…no handover active"               '[ ! -e "$STATE/lock-handover-active" ] && [ -f "$T/hypridle-running" ]'

printf '%s checks, %s\n' "$n" "$([ $fail = 0 ] && echo pass || echo FAIL)"
exit $fail
