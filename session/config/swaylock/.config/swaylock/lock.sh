#!/bin/sh
# Launch swaylock idempotently, inheriting the cached blurred awww wallpaper when present
# and otherwise falling back to the active solid lockGround color in ~/.config/swaylock/config.
set -eu

if pgrep -u "$(id -u)" -x swaylock >/dev/null 2>&1; then
    exit 0
fi

bg=${XDG_CACHE_HOME:-$HOME/.cache}/shellf/lock-wallpaper.png
if [ -r "$bg" ]; then
    exec swaylock --daemonize -i "$bg" -s fill
fi
exec swaylock --daemonize
