#!/bin/sh
# Headless tests: each spec drives a real shellf in its own headless Sway on a private D-Bus,
# with stubs and fake services. Never touches the running session.
#   run.sh                 every spec
#   run.sh levels tray     just these (--list names them)
#   run.sh --changed       the ones the uncommitted changes call for
#   run.sh --failed        the ones that failed last time
#   run.sh --restyle[=N]   with other colours, sizes, edge and tile order (seed N): a spec that
#                          fails only here depends on looks, and is the thing to fix
#   --jobs=N  --out=DIR    SPEC_TIMEOUT_MS=240000 bounds one spec
# Exit: 0 pass, 1 a check failed, 2 harness error, 124 a spec hung.
HERE=$(cd "$(dirname "$0")" && pwd)
# Keep the machine awake for the run, and only for it: a suspend in the middle stops every clock
# and fails whatever was waiting. `idle` also holds swayidle's timers; closing the lid still suspends.
if systemd-inhibit --what=sleep:idle true 2>/dev/null; then
    exec systemd-inhibit --what=sleep:idle --mode=block --who="shellf tests" --why="headless test run" node "$HERE/run.mjs" "$@"
fi
exec node "$HERE/run.mjs" "$@"
