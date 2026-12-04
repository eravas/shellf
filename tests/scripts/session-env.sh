#!/bin/sh
# Both compositors' session configs pass the whole session environment into the systemd user
# manager and D-Bus activation (Stage 10e), with real values (nothing hard-coded).
#   tests/scripts/session-env.sh     Exit 0 = pass, 1 = a check failed.
# Hyprland: the names on its dbus-update-activation-environment --systemd line(s).
# MangoWC: what mango imports itself (the "# mango imports itself:" line, read from its
# source) plus its exec_once import lines.
set -u
cd "$(dirname "$0")/../.." || exit 2
NEED="WAYLAND_DISPLAY DISPLAY XDG_CURRENT_DESKTOP XDG_SESSION_TYPE XDG_SESSION_DESKTOP"
HYPR=session/config/hypr/.config/hypr/hyprland.lua
MANGO=session/config/mango/.config/mango/config.conf
fail=0; n=0
ok()  { n=$((n + 1)); printf 'ok   %s\n' "$1"; }
bad() { n=$((n + 1)); fail=1; printf 'FAIL %s\n' "$1"; }
words() { tr -c 'A-Z_\n' ' ' | tr ' ' '\n' | grep -E '^[A-Z][A-Z_]+$'; }
covers() {   # $1 what, $2 text holding the names; every name in NEED among them
    have=$(printf '%s\n' "$2" | words | sort -u); miss=""
    for v in $NEED; do printf '%s\n' "$have" | grep -qx "$v" || miss="$miss $v"; done
    if [ -z "$miss" ]; then ok "$1 passes all of: $NEED"; else bad "$1 is missing:$miss"; fi
}
covers "hyprland.lua" "$(grep -E 'dbus-update-activation-environment --systemd' "$HYPR" | grep -v '^\s*--')"
covers "mango config.conf (its own list + exec_once)" "$(sed -n 's/^# mango imports itself://p' "$MANGO"
    grep -E '^exec(_once)?=.*(dbus-update-activation-environment --systemd|systemctl --user import-environment)' "$MANGO")"
hits=$(grep -rnE 'XDG_SESSION_TYPE[=,] *wayland|XDG_SESSION_TYPE=' session dist 2>/dev/null | grep -vE ':\s*(#|--)' )
if [ -z "$hits" ]; then ok "XDG_SESSION_TYPE is never hard-coded (session/, dist/: no env=, Environment=, environment.d)"
else bad "XDG_SESSION_TYPE hard-coded: $hits"; fi
# Stage 10e: the configs call `shellf <subcommand>` on PATH (the package's or the dev shim),
# never a path inside a tree.
hits=$(grep -rnE '/usr/share/shellf|shellf-live|scripts/lock-cmd|qs ipc' session/config | grep -vE ':\s*(#|--)' )
if [ -z "$hits" ]; then ok "the session configs call only \`shellf <subcommand>\`"
else bad "a session config names a path in the tree or qs directly: $hits"; fi
printf '%s checks, %s\n' "$n" "$([ $fail = 0 ] && echo pass || echo FAIL)"
exit $fail
