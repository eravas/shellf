#!/bin/sh
# Tier A: run driver.mjs inside a headless Sway on a private D-Bus session bus.
# Never touches the live compositor: the Hyprland signature, WAYLAND_DISPLAY and SWAYSOCK
# inherited from a desktop session are unset first.
#   tests/headless/run.sh [out-dir]       QUICK=1 skips the minute-boundary clock check
#   HEADLESS_TIMEOUT=<s>   the whole run's limit (default 2400; the full suite took 1266 s on
#                          the Inspiron, 2026-12-04). Each section's time is printed as it ends.
# Exit: 0 pass, 1 a check failed, 2 harness error, 124 hang (outer timeout).
REPO=$(cd "$(dirname "$0")/../.." && pwd)
# Keep the machine awake for the run, and only for it: a suspend in the middle stops every clock
# and fails whatever was waiting. `idle` also makes swayidle hold its timers (so no idle lock
# either) and start them afresh when the run ends; closing the lid still suspends.
if [ -z "${SHELLF_TESTS_AWAKE:-}" ] && systemd-inhibit --what=sleep:idle true 2>/dev/null; then
    export SHELLF_TESTS_AWAKE=1
    exec systemd-inhibit --what=sleep:idle --mode=block --who="shellf tests" --why="headless test run" sh "$REPO/tests/headless/run.sh" "$@"
fi
OUT=${1:-$(mktemp -d "${TMPDIR:-/tmp}/shellf-headless.XXXXXX")}
mkdir -p "$OUT"

cat > "$OUT/sway.cfg" <<EOF
output HEADLESS-1 resolution 1280x720
exec sh -c 'REPO="$REPO" OUT="$OUT" QUICK="${QUICK:-0}" ONLY="${ONLY:-}" node "$REPO/tests/headless/driver.mjs" > "$OUT/driver.log" 2>&1; echo \$? > "$OUT/driver.rc"; swaymsg exit'
EOF

rm -f "$OUT/driver.rc"
# The real login screen's theme and wallpaper are neither read nor written.
export SHELLF_GREETER_DIR="$OUT/greeter" SHELLF_GREETER_THEME_FILE="$OUT/greeter/theme" SHELLF_GREETER_BG="$OUT/greeter/wallpaper.png"
env -u HYPRLAND_INSTANCE_SIGNATURE -u MANGO_INSTANCE_SIGNATURE -u WAYLAND_DISPLAY -u SWAYSOCK -u DISPLAY \
    dbus-run-session -- env WLR_BACKENDS=headless WLR_LIBINPUT_NO_DEVICES=1 \
    XDG_SESSION_TYPE=wayland XDG_CURRENT_DESKTOP=sway \
    timeout "${HEADLESS_TIMEOUT:-2400}" sway -c "$OUT/sway.cfg" > "$OUT/sway.log" 2>&1
sway_rc=$?

cat "$OUT/driver.log" 2>/dev/null
echo "artifacts: $OUT"
if [ "$sway_rc" = 124 ]; then
    echo "HANG: headless run exceeded ${HEADLESS_TIMEOUT:-2400} s; sections finished before that:"
    grep '^time ' "$OUT/driver.log" 2>/dev/null
    exit 124
fi
[ -f "$OUT/driver.rc" ] || { echo "harness error: driver did not finish (sway rc $sway_rc)"; exit 2; }
exit "$(cat "$OUT/driver.rc")"
