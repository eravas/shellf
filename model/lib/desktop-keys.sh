#!/bin/sh
# The desktop-entry keys Quickshell's DesktopEntries doesn't expose: OnlyShowIn, NotShowIn,
# TryExec (from the [Desktop Entry] group only). Prints "<id>\t<key>\t<value>" per key, plus
# "<id>\tseen\t<dir>" and "<id>\tend\t" around each file, "<id>\tfile\t<path>" (for Exec's %k),
# and "TryExecFound" 1/0 for every TryExec. Directories in XDG order ($XDG_DATA_HOME, then
# $XDG_DATA_DIRS); the desktop id is the path under applications/ with "/" → "-".
# model/apps.mjs keeps the first file per id.
# Read-only; bounded by the caller (Command).
dirs="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
set -f
IFS=:
for d in ${XDG_DATA_DIRS:-/usr/local/share:/usr/share}; do
    while [ "$d" != "/" ] && [ "${d%/}" != "$d" ]; do d=${d%/}; done
    [ -n "$d" ] && dirs="$dirs:$d/applications"
done
for d in $dirs; do
    while [ "$d" != "/" ] && [ "${d%/}" != "$d" ]; do d=${d%/}; done
    [ -d "$d" ] || continue
    find -L "$d" -type f -name '*.desktop' -print0 2>/dev/null |
        xargs -0 -r awk -v base="$d" '
            { sub(/\r$/, "") }
            FNR == 1 { if (id != "") print id "\tend\t"; grp = ""; id = substr(FILENAME, length(base) + 2); gsub("/", "-", id); sub(/\.desktop$/, "", id); print id "\tseen\t" base; print id "\tfile\t" FILENAME }
            /^\[/ { grp = $0; next }
            grp == "[Desktop Entry]" && /^(OnlyShowIn|NotShowIn|TryExec)=/ {
                k = substr($0, 1, index($0, "=") - 1); print id "\t" k "\t" substr($0, index($0, "=") + 1) }
            END { if (id != "") print id "\tend\t" }'
done | while IFS="$(printf '\t')" read -r id key value; do
    printf '%s\t%s\t%s\n' "$id" "$key" "$value"
    if [ "$key" = TryExec ]; then
        command -v "$value" >/dev/null 2>&1 && f=1 || f=0
        printf '%s\tTryExecFound\t%s\n' "$id" "$f"
    fi
done
