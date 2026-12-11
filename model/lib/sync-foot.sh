#!/bin/sh
# Gives this session's foot windows the scheme's colours at once. foot reads its config only at
# start, so: a signal switches the server (open windows and later ones) to its dark or light
# palette, and the colours themselves go to each open window as OSC codes, in case they are newer
# than the ones foot started with. The same codes are kept in foot/sequences for a new window's
# shell to print (the dotfiles' .zshrc does).
# Usage: sync-foot.sh <light|dark>      Called by sync-theme.sh; a no-op without foot.
set -eu
scheme=$1
case $scheme in light) sig=USR2 ;; dark) sig=USR1 ;; *) echo "sync-foot: expected light or dark" >&2; exit 2 ;; esac
dir=${XDG_CONFIG_HOME:-$HOME/.config}/foot
[ -f "$dir/colors-$scheme.ini" ] || exit 0

seq=$(awk -v want="[colors-$scheme]" '
    function osc(n, hex) { printf "\033]%s;#%s\033\\", n, hex }
    /^\[/ { on = ($0 == want); next }
    !on { next }
    { eq = index($0, "="); k = substr($0, 1, eq - 1); v = substr($0, eq + 1) }
    k == "foreground" { osc(10, v) }
    k == "background" { osc(11, v) }
    k == "cursor" { split(v, c, " "); osc(12, c[2]) }
    k == "selection-background" { osc(17, v) }
    k == "selection-foreground" { osc(19, v) }
    k ~ /^regular[0-7]$/ { osc("4;" substr(k, 8), v) }
    k ~ /^bright[0-7]$/ { osc("4;" (substr(k, 7) + 8), v) }' "$dir/colors-$scheme.ini")
tmp=$(mktemp "$dir/.sequences.XXXXXX")
printf '%s' "$seq" > "$tmp"
mv -f -- "$tmp" "$dir/sequences"

[ "${SHELLF_DRY_RUN:-0}" != 1 ] && [ -n "${WAYLAND_DISPLAY:-}" ] && command -v pgrep >/dev/null 2>&1 || exit 0
# Only the terminals of this very session, not another one's (or a test's).
mine() { tr '\0' '\n' < "/proc/$1/environ" 2>/dev/null | grep -qxF "$2"; }
pids=""
for pid in $(pgrep -u "$(id -u)" -x foot || true); do
    mine "$pid" "WAYLAND_DISPLAY=$WAYLAND_DISPLAY" && mine "$pid" "XDG_RUNTIME_DIR=${XDG_RUNTIME_DIR:-}" || continue
    kill -s "$sig" "$pid" 2>/dev/null && pids="$pids $pid"
done
[ -n "$pids" ] || exit 0
sleep 0.2   # the switch resets the window to foot's own copy; ours comes after
for pid in $pids; do
    for tty in $(ps -o tty= --ppid "$pid" | sort -u); do
        [ -w "/dev/$tty" ] && printf '%s' "$seq" > "/dev/$tty" || true
    done
done
