#!/bin/sh
# Tier A: run driver.mjs inside a headless Sway on a private D-Bus session bus.
# Never touches the live compositor: the Hyprland signature, WAYLAND_DISPLAY and SWAYSOCK
# inherited from a desktop session are unset first.
#   tests/headless/run.sh [out-dir]       QUICK=1 skips the minute-boundary clock check
# Exit: 0 pass, 1 a check failed, 2 harness error, 124 hang (outer timeout).
REPO=$(cd "$(dirname "$0")/../.." && pwd)
OUT=${1:-$(mktemp -d "${TMPDIR:-/tmp}/shellf-headless.XXXXXX")}
mkdir -p "$OUT"

cat > "$OUT/sway.cfg" <<EOF
output HEADLESS-1 resolution 1280x720
exec sh -c 'REPO="$REPO" OUT="$OUT" QUICK="${QUICK:-0}" ONLY="${ONLY:-}" node "$REPO/tests/headless/driver.mjs" > "$OUT/driver.log" 2>&1; echo \$? > "$OUT/driver.rc"; swaymsg exit'
EOF

rm -f "$OUT/driver.rc"
env -u HYPRLAND_INSTANCE_SIGNATURE -u WAYLAND_DISPLAY -u SWAYSOCK -u DISPLAY \
    dbus-run-session -- env WLR_BACKENDS=headless WLR_LIBINPUT_NO_DEVICES=1 \
    XDG_SESSION_TYPE=wayland XDG_CURRENT_DESKTOP=sway \
    timeout "${HEADLESS_TIMEOUT:-1200}" sway -c "$OUT/sway.cfg" > "$OUT/sway.log" 2>&1
sway_rc=$?

cat "$OUT/driver.log" 2>/dev/null
echo "artifacts: $OUT"
if [ "$sway_rc" = 124 ]; then echo "HANG: headless run exceeded ${HEADLESS_TIMEOUT:-1200} s"; exit 124; fi
[ -f "$OUT/driver.rc" ] || { echo "harness error: driver did not finish (sway rc $sway_rc)"; exit 2; }
exit "$(cat "$OUT/driver.rc")"
