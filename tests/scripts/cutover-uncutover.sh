#!/bin/sh
# Tests scripts/cutover and scripts/uncutover in a sandbox: a throwaway HOME with fixture
# configs, and stubs for every outside command, so nothing reaches the real session.
#   tests/scripts/cutover-uncutover.sh     Exit 0 = pass, 1 = a check failed, 2 = setup error.
#   KEEP=1 ...                             Keep the sandbox and print its path.
# Stubs (in $T/bin, first on PATH): hyprctl (answers from the fixture files), systemctl
# (unit state as files in $T/sys), qs (IPC always answers), and ~/.local/bin/illuminated
# (apply/stop/start). "Illuminated" is a perl process whose command line is exactly the
# one cutover and uncutover look for. Covers: backup set (with and without hypridle.conf),
# edits, AFTER, restore with checksums, changed-since for files edited after the cutover.
set -u
SRC=$(cd "$(dirname "$0")/../.." && pwd)
T=$(mktemp -d "${TMPDIR:-/tmp}/shellf-cutover-test.XXXXXX") || exit 2
cleanup() {
    [ -f "$T/ill.pid" ] && kill "$(cat "$T/ill.pid")" 2>/dev/null
    if [ "${KEEP:-0}" = 1 ]; then echo "sandbox kept: $T"; else rm -rf "$T"; fi
}
trap cleanup EXIT

fail=0; n=0
ok()  { n=$((n + 1)); printf 'ok   %s\n' "$1"; }
bad() { n=$((n + 1)); fail=1; printf 'FAIL %s\n' "$1"; [ -n "${2:-}" ] && printf '     %s\n' "$2"; }
check() { if eval "$2"; then ok "$1"; else bad "$1" "condition: $2"; fi; }

# ---- Stubs.
mkdir -p "$T/bin" "$T/sys" "$T/run" || exit 2
cat > "$T/bin/hyprctl" <<'EOF'
#!/bin/sh
[ "$1" = -j ] && shift
G=$HOME/.config/illuminated/generated/hyprland.lua
case "$1" in
    version) echo '{"tag": "sandbox"}' ;;
    configerrors) echo '[""]' ;;
    binds) if grep -q 'SUPER + SPACE' "$G"; then echo '[{"modmask": 64, "key": "SPACE"}]'; else echo '[]'; fi ;;
    layers) [ -f "$SANDBOX/sys/shellf.service.active" ] && echo '{"X": {"levels": {"2": [{"namespace": "shellf"}]}}}' || echo '{}' ;;
    dispatch) case "$2" in *start*) "$HOME/.local/bin/illuminated" start ;; esac ;;
    *) exit 1 ;;
esac
EOF
cat > "$T/bin/systemctl" <<'EOF'
#!/bin/sh
[ "$1" = --user ] && shift
D=$SANDBOX/sys
last() { eval echo "\${$#}"; }
u=$(last "$@")
case "$1" in
    show) case "$3" in
              LoadState) echo loaded ;;
              MainPID) [ -f "$D/$u.active" ] && echo 4242 || echo 0 ;;
              *) echo "" ;;
          esac ;;
    is-active) [ -f "$D/$u.active" ] ;;
    is-enabled) if [ -f "$D/$u.masked" ]; then echo masked; elif [ -f "$D/$u.enabled" ]; then echo enabled; else echo disabled; exit 1; fi ;;
    enable) touch "$D/$u.enabled"; [ "$2" = --now ] && touch "$D/$u.active" ;;
    disable) rm -f "$D/$u.enabled"; [ "$2" = --now ] && rm -f "$D/$u.active" ;;
    stop) rm -f "$D/$u.active" ;;
    mask) touch "$D/$u.masked" ;;
    unmask) rm -f "$D/$u.masked" ;;
    daemon-reload) ;;
    *) exit 1 ;;
esac
EOF
printf '#!/bin/sh\nexit 0\n' > "$T/bin/qs"
chmod +x "$T/bin/"*

H=$T/home
fixtures() {  # $1 = 1: with hypridle.conf
    rm -rf "$H"; mkdir -p "$H/.config/illuminated/generated" "$H/.config/hypr" "$H/.local/bin" \
        "$H/.local/share/shellf-live" "$H/.local/share/illuminated/quickshell" || exit 2
    touch "$H/.local/share/shellf-live/shell.qml"
    cat > "$H/.config/illuminated/config.toml" <<'EOF'
[binds]
"SUPER+L" = "lock"
"SUPER+R" = "launcher"          # was fuzzel in hyprland.lua
EOF
    cat > "$H/.config/hypr/hyprland.lua" <<'EOF'
local menu = "fuzzel"
-- SUPER+R opens the Illuminated launcher (config.toml [binds]); fuzzel stays installed
-- hl.bind(mainMod .. " + R", hl.dsp.exec_cmd(menu))
EOF
    printf 'hl.on("hyprland.start", function () hl.exec_cmd("illuminated start") end)\nhl.bind("SUPER + SPACE", x)\n' \
        > "$H/.config/illuminated/generated/hyprland.lua"
    echo 'bind=SUPER,space,spawn,x' > "$H/.config/illuminated/generated/mango.conf"
    [ "$1" = 1 ] && printf 'general {\n    lock_cmd = illuminated lock\n}\n' > "$H/.config/hypr/hypridle.conf"
    cat > "$H/.local/bin/illuminated" <<'EOF'
#!/bin/sh
G=$HOME/.config/illuminated/generated
Q=$HOME/.local/share/illuminated/quickshell/shell.qml
case "$1" in
    apply) if grep -q '^autostart = false' "$HOME/.config/illuminated/config.toml"; then
               : > "$G/hyprland.lua"; : > "$G/mango.conf"; fi ;;
    stop) [ -f "$SANDBOX/ill.pid" ] && kill "$(cat "$SANDBOX/ill.pid")" && rm -f "$SANDBOX/ill.pid" ;;
    start) perl -e '$0 = "quickshell -p $ARGV[0] --no-duplicate"; sleep 300' "$Q" >/dev/null 2>&1 &
           echo $! > "$SANDBOX/ill.pid" ;;
esac
EOF
    chmod +x "$H/.local/bin/illuminated"
    rm -f "$T/sys/"*; touch "$T/sys/mako.service.masked"
}

run() {  # run <script> : the script under the sandbox environment
    env -i PATH="$T/bin:/usr/bin:/bin" HOME="$H" SANDBOX="$T" XDG_STATE_HOME="$H/.local/state" \
        XDG_RUNTIME_DIR="$T/run" HYPRLAND_INSTANCE_SIGNATURE=sandbox sh "$@"
}
sums() { (cd "$H" && sha256sum .config/illuminated/config.toml .config/hypr/hyprland.lua \
          .config/illuminated/generated/* $( [ -f .config/hypr/hypridle.conf ] && echo .config/hypr/hypridle.conf )); }

# The stubs must shadow the real tools, or the test would touch the live session.
[ "$(env -i PATH="$T/bin:/usr/bin:/bin" sh -c 'command -v systemctl; command -v hyprctl; command -v qs')" = \
  "$T/bin/systemctl
$T/bin/hyprctl
$T/bin/qs" ] || { echo "setup: stubs don't shadow the real tools"; exit 2; }
command -v perl >/dev/null || { echo "setup: perl missing"; exit 2; }

for with_idle in 1 0; do
    tag=$([ $with_idle = 1 ] && echo "with hypridle.conf" || echo "without hypridle.conf")
    fixtures $with_idle
    run "$H/.local/bin/illuminated" start; sleep 0.3
    before=$(sums)

    out=$(run "$SRC/scripts/cutover" 2>&1); rc=$?
    check "$tag: cutover exits 0" '[ $rc = 0 ] || { echo "$out"; false; }'
    BK=$(cat "$H/.local/state/shellf/cutover-active" 2>/dev/null)
    check "$tag: MANIFEST = the files before the cutover" '[ "$(cat "$BK/MANIFEST")" = "$before" ]'
    if [ $with_idle = 1 ]; then
        check "$tag: hypridle.conf backed up" 'cmp -s "$BK/files/.config/hypr/hypridle.conf" "$H/.config/hypr/hypridle.conf"'
        check "$tag: hypridle.conf in AFTER" 'grep -q " .config/hypr/hypridle.conf$" "$BK/AFTER"'
    else
        check "$tag: no hypridle.conf entry" '! grep -q hypridle "$BK/MANIFEST" "$BK/AFTER"'
    fi
    check "$tag: AFTER = the files after the cutover" '[ "$(cat "$BK/AFTER")" = "$(sums)" ]'
    check "$tag: unit active, Illuminated stopped" '[ -f "$T/sys/shellf.service.active" ] && [ ! -f "$T/ill.pid" ]'

    # Edits after the cutover (as in the Stage 2 follow-ups), then undo.
    echo '-- edited after the cutover' >> "$H/.config/hypr/hyprland.lua"
    [ $with_idle = 1 ] && sed -i 's/illuminated lock/swaylock --daemonize/' "$H/.config/hypr/hypridle.conf"
    out=$(run "$BK/uncutover" 2>&1); rc=$?
    check "$tag: uncutover exits 0" '[ $rc = 0 ] || { echo "$out"; false; }'
    check "$tag: every file back, checksums as before" '[ "$(sums)" = "$before" ]'
    check "$tag: edited hyprland.lua kept in changed-since" 'grep -q "edited after" "$BK/changed-since/.config/hypr/hyprland.lua"'
    if [ $with_idle = 1 ]; then
        check "$tag: edited hypridle.conf kept in changed-since" 'grep -q swaylock "$BK/changed-since/.config/hypr/hypridle.conf"'
    fi
    check "$tag: untouched files not in changed-since" '[ ! -e "$BK/changed-since/.config/illuminated/config.toml" ]'
    check "$tag: unit off, mako masked, Illuminated started, no active cutover" \
        '[ ! -f "$T/sys/shellf.service.active" ] && [ ! -f "$T/sys/shellf.service.enabled" ] && [ -f "$T/sys/mako.service.masked" ] && [ -f "$T/ill.pid" ] && [ ! -e "$H/.local/state/shellf/cutover-active" ]'
    [ -f "$T/ill.pid" ] && kill "$(cat "$T/ill.pid")" 2>/dev/null; rm -f "$T/ill.pid"
done

echo "$n checks, $([ $fail = 0 ] && echo pass || echo FAIL)"
exit $fail
