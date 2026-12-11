#!/bin/sh
# Cache a slightly blurred copy of the active awww wallpaper for hyprlock at
# $XDG_CACHE_HOME/shellf/lock-wallpaper.png so locking on idle or suspend never blocks.
# Usage:
#   sync-lock-bg.sh <image-path>
#   sync-lock-bg.sh --clear
set -eu

bg_arg=${1:-}
bg_dir=${XDG_CACHE_HOME:-$HOME/.cache}/shellf
bg_out=$bg_dir/lock-wallpaper.png
bg_meta=$bg_dir/lock-wallpaper.meta

if [ "$bg_arg" = "--clear" ]; then
    rm -f -- "$bg_out" "$bg_meta"
    exit 0
fi

if [ -z "$bg_arg" ] || [ ! -f "$bg_arg" ] || [ ! -r "$bg_arg" ]; then
    exit 0
fi

bg_stat=$(stat -L -c '%Y:%s' -- "$bg_arg" 2>/dev/null || echo 0:0)
bg_stamp="v1|$bg_arg|$bg_stat"
if [ -r "$bg_out" ] && [ -r "$bg_meta" ] && [ "$(cat "$bg_meta" 2>/dev/null || true)" = "$bg_stamp" ]; then
    exit 0
fi

if ! command -v ffmpeg >/dev/null 2>&1; then
    exit 0
fi

bg_tmp=""
bg_metatmp=""
bg_greeter_tmp=""
bg_pid=""
bg_cleanup() {
    [ -n "${bg_pid:-}" ] && kill "$bg_pid" 2>/dev/null || true
    rm -f -- "${bg_tmp:-}" "${bg_metatmp:-}" "${bg_greeter_tmp:-}"
}
trap bg_cleanup EXIT
trap 'exit 143' TERM
trap 'exit 130' INT
trap 'exit 129' HUP

mkdir -p -- "$bg_dir"
bg_tmp=$(mktemp "$bg_dir/lock-wallpaper.XXXXXX.png") || exit 1
nice -n 10 ffmpeg -nostdin -v error -y -i "$bg_arg" -vf 'scale=min(1920\,iw):-2,gblur=sigma=8' -frames:v 1 "$bg_tmp" &
bg_pid=$!
if wait "$bg_pid"; then
    bg_pid=""
    mv -f -- "$bg_tmp" "$bg_out"
    bg_tmp=""
    greeter_dir=${SHELLF_GREETER_DIR:-/var/cache/shellf-greeter}   # overridden by tests only
    if [ -d "$greeter_dir" ] && [ ! -L "$greeter_dir" ] && [ -O "$greeter_dir" ] && [ -w "$greeter_dir" ]; then
        if bg_greeter_tmp=$(mktemp "$greeter_dir/.wallpaper.XXXXXX" 2>/dev/null); then
            if cp -f -- "$bg_out" "$bg_greeter_tmp" && chmod 644 "$bg_greeter_tmp" && mv -f -- "$bg_greeter_tmp" "$greeter_dir/wallpaper.png"; then
                bg_greeter_tmp=""
            else
                rm -f -- "$bg_greeter_tmp"
                bg_greeter_tmp=""
            fi
        fi
    fi
    bg_metatmp=$(mktemp "$bg_dir/lock-wallpaper.meta.XXXXXX") || { rm -f -- "$bg_out"; exit 1; }
    if printf '%s\n' "$bg_stamp" > "$bg_metatmp"; then
        mv -f -- "$bg_metatmp" "$bg_meta"
        bg_metatmp=""
    else
        rm -f -- "$bg_out"
        exit 1
    fi
else
    bg_pid=""
    exit 1
fi
