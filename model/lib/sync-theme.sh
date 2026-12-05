#!/bin/sh
# Sync external tool theme selections (qt6ct, swaylock, swaync) with shellf's light/dark scheme.
# Usage: sync-theme.sh <light|dark>
# Never edits files through stow symlinks into the repository; atomically replaces or repoints
# files under $XDG_CONFIG_HOME (default ~/.config). Gracefully no-ops when a tool or its config
# is absent so standalone shellf installs never fail.
set -eu

scheme=${1:-}
case "$scheme" in
    light|dark) ;;
    *) echo "sync-theme: expected light or dark (got '${scheme:-}')" >&2; exit 2 ;;
esac

cfg=${XDG_CONFIG_HOME:-$HOME/.config}

# qt6ct: update color_scheme_path only when qt6ct.conf is managed by shellf (references shellf-*).
qt_conf=$cfg/qt6ct/qt6ct.conf
qt_scheme=$cfg/qt6ct/colors/shellf-$scheme.conf
if [ -f "$qt_conf" ] && [ -f "$qt_scheme" ] && grep -q 'shellf-\(light\|dark\)\.conf' "$qt_conf"; then
    tmp_conf=$(mktemp "$cfg/qt6ct/qt6ct.conf.XXXXXX") || exit 1
    if sed "s|^color_scheme_path=.*|color_scheme_path=$qt_scheme|" "$qt_conf" > "$tmp_conf"; then
        mv -f "$tmp_conf" "$qt_conf"
    else
        rm -f "$tmp_conf"
        exit 1
    fi
fi

# swaylock: repoint ~/.config/swaylock/config symlink to config-<scheme>.
if [ -f "$cfg/swaylock/config-$scheme" ]; then
    ln -sfn "config-$scheme" "$cfg/swaylock/config"
fi

# swaync: repoint colors.css symlink and reload CSS if swaync is running.
if [ -f "$cfg/swaync/colors-$scheme.css" ]; then
    ln -sfn "colors-$scheme.css" "$cfg/swaync/colors.css"
    if command -v swaync-client >/dev/null 2>&1; then
        if [ "${SHELLF_THEME_RELOAD_SWAYNC:-}" = 1 ] || busctl --user --timeout=1 status org.erikreider.swaync.cc >/dev/null 2>&1; then
            timeout 1 swaync-client -rs >/dev/null 2>&1 || true
        fi
    fi
fi

# fuzzel: repoint ~/.config/fuzzel/fuzzel.ini symlink to fuzzel-<scheme>.ini.
if [ -f "$cfg/fuzzel/fuzzel-$scheme.ini" ]; then
    ln -sfn "fuzzel-$scheme.ini" "$cfg/fuzzel/fuzzel.ini"
fi
