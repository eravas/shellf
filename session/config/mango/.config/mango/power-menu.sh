#!/bin/sh
# Fallback power menu when shellf does not answer within 1 s (mirrors hyprland.lua).
# "lock" is first so a stray Enter only locks; Esc does nothing.
choice=$(printf 'lock\nsuspend\nlogout\nreboot\npoweroff\n' | fuzzel --dmenu --prompt 'power: ')
case "$choice" in
    lock) loginctl lock-session ;;
    suspend) systemctl suspend ;;
    logout) mmsg dispatch quit ;;
    reboot) systemctl reboot ;;
    poweroff) systemctl poweroff ;;
esac
