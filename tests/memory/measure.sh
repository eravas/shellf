#!/bin/sh
# shellf's idle memory, one fixed method (Stage 10d item 0). Use only this for memory figures.
#   tests/memory/measure.sh [-r rounds] [-s settle] [-k skin] [-e VAR=value] [-x scenario] [-o out] <label=commit>...
#   e.g. tests/memory/measure.sh -r 5 main=main
#        tests/memory/measure.sh -r 2 s7=6024b0f s8=1e2ae93 head=HEAD
#
# Method:
#   - Each commit's tree is exported with `git archive` (the working tree is never measured,
#     so commit what you measure). Instances run `qs -p <tree>`.
#   - One headless Sway (1920x1080, software rendering, private session bus), started by this
#     script; the live compositor is never touched (its variables are unset, as in run.sh).
#   - The same inputs for every commit, none from the host: the harness's wpctl/brightnessctl
#     stubs on PATH, PipeWire unreachable, storage on a bus that doesn't exist (storage
#     unavailable), dry run, polkit and notifications off, state, runtime dir and config in
#     the run's folder. Config: bar on the left; `-k <skin>` sets appearance.skin (the
#     tree's own tests/skins are on SHELLF_SKIN_DIRS).
#   - Rounds alternate: round 1 runs every commit in the order given, round 2 the same, ...
#     One instance at a time.
#   - Settle: from the first answer to `qs ipc ... dump`, wait `settle` seconds (default 45),
#     then read /proc/<pid>/status (VmRSS, RssAnon, RssFile, RssShmem) and
#     /proc/<pid>/smaps_rollup (Pss, Pss_Anon, Pss_File, Pss_Shmem, Private_* = USS).
#     `sharers` is how many processes (of ours) map libQt6Quick at that moment: PSS splits
#     shared pages among them, so it moves with whatever else is running.
#   - Output: <out>/memory.csv (kB) and a summary per label (mean and spread of PSS, RSS, USS).
#   - USS is the figure to compare: PSS adds a share of the libraries' resident pages, which
#     moves by several MB between sessions with identical code (see docs/architecture.md).
#   - `-e VAR=value` adds an environment variable to every instance (e.g. SHELLF_FRAME_METER=1).
#   - `-x scenario` measures something other than idle (tests/memory/inner.mjs):
#       launcher   the launcher opened and closed 40 times (real desktop entries and icons:
#                  XDG_DATA_DIRS is the host's), sampled after 0, 10, 20 and 40 opens
#       expansion  with an in-bar skin (-k scene-stub-inbar): per module, before an open,
#                  while open and after the close (settled), and the frames of the lift
# Exit: 0 done, 2 harness error.
REPO=$(cd "$(dirname "$0")/../.." && pwd)
ROUNDS=2 SETTLE=45 SKIN="" OUT="" EXTRA="" SCENARIO=idle
while getopts r:s:k:o:e:x: o; do
    case $o in r) ROUNDS=$OPTARG ;; s) SETTLE=$OPTARG ;; k) SKIN=$OPTARG ;; o) OUT=$OPTARG ;; e) EXTRA="$EXTRA $OPTARG" ;;
        x) SCENARIO=$OPTARG ;; *) exit 2 ;; esac
done
shift $((OPTIND - 1))
[ $# -gt 0 ] || { echo "usage: $0 [-r rounds] [-s settle] [-k skin] [-o out] label=commit..." >&2; exit 2; }
OUT=${OUT:-$(mktemp -d "${TMPDIR:-/tmp}/shellf-memory.XXXXXX")}
mkdir -p "$OUT/trees"

# Export every tree first (outside Sway: git may be slow on the HDD).
SPECS=""
for spec in "$@"; do
    label=${spec%%=*} rev=${spec#*=}
    sha=$(git -C "$REPO" rev-parse --short "$rev^{commit}") || exit 2
    if [ ! -d "$OUT/trees/$sha" ]; then
        mkdir -p "$OUT/trees/$sha" && git -C "$REPO" archive "$sha" | tar -x -C "$OUT/trees/$sha" || exit 2
    fi
    SPECS="$SPECS $label=$sha"
done

cat > "$OUT/sway.cfg" <<EOF
output HEADLESS-1 resolution 1920x1080
exec sh -c 'REPO="$REPO" OUT="$OUT" ROUNDS="$ROUNDS" SETTLE="$SETTLE" SKIN="$SKIN" SPECS="$SPECS" EXTRA="$EXTRA" SCENARIO="$SCENARIO" node "$REPO/tests/memory/inner.mjs" > "$OUT/inner.log" 2>&1; echo \$? > "$OUT/inner.rc"; swaymsg exit'
EOF
rm -f "$OUT/inner.rc"
env -u HYPRLAND_INSTANCE_SIGNATURE -u WAYLAND_DISPLAY -u SWAYSOCK -u DISPLAY \
    dbus-run-session -- env WLR_BACKENDS=headless WLR_LIBINPUT_NO_DEVICES=1 \
    timeout 7200 sway -c "$OUT/sway.cfg" > "$OUT/sway.log" 2>&1
cat "$OUT/inner.log" 2>/dev/null
echo "artifacts: $OUT"
[ -f "$OUT/inner.rc" ] || { echo "harness error: no result"; exit 2; }
exit "$(cat "$OUT/inner.rc")"
