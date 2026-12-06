#!/bin/sh
# Fallback power menu when shellf does not answer within 1 s (mirrors hyprland.lua).
# "lock" is first so a stray Enter only locks; Esc does nothing.
choice=$(printf 'lock\nsuspend\nlogout\nreboot\npoweroff\n' | rofi -dmenu -p 'power')
case "$choice" in
    lock) loginctl lock-session ;;
    suspend) systemctl suspend ;;
    logout)
        if [ -n "${HYPRLAND_INSTANCE_SIGNATURE:-}" ] && command -v hyprctl >/dev/null 2>&1; then
            hyprctl dispatch exit
        elif command -v mmsg >/dev/null 2>&1; then
            mmsg dispatch quit
        else
            loginctl terminate-session "${XDG_SESSION_ID:-}"
        fi ;;
    reboot) systemctl reboot ;;
    poweroff) systemctl poweroff ;;
esac
