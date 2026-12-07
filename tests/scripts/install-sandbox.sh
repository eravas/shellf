#!/bin/bash
# shellcheck disable=SC2034  # variables are read inside check's eval strings
# install.sh --apply and --remove --apply in a sandbox HOME, with stubbed sudo, pacman,
# systemctl and yay (they record what they're asked and change nothing), and the real stow.
# shellf and shellf-session are "installed at HEAD" in the stub, so nothing is built.
#   tests/scripts/install-sandbox.sh      Exit 0 = pass, 1 = a check failed, 2 = setup error.
set -u
SRC=$(cd "$(dirname "$0")/../.." && pwd)
command -v stow >/dev/null || { echo "stow not installed: skipped"; echo "0 checks, pass"; exit 0; }
[ -f /etc/arch-release ] || { echo "not Arch: skipped"; echo "0 checks, pass"; exit 0; }
T=$(mktemp -d "${TMPDIR:-/tmp}/shellf-install-test.XXXXXX") || exit 2
trap '[ -n "${KEEP:-}" ] || rm -rf "$T"' EXIT
fail=0; n=0
ok()  { n=$((n + 1)); printf 'ok   %s\n' "$1"; }
bad() { n=$((n + 1)); fail=1; printf 'FAIL %s\n' "$1"; }
check() { if eval "$2"; then ok "$1"; else bad "$1"; echo "     condition: $2"; fi; }

H=$T/home; B=$T/bin; mkdir -p "$H/.config/hypr" "$H/.config/kitty" "$B" "$T/enabled"
rel=$(awk -F= '/^pkgrel=/{ v=$2; sub(/#.*/, "", v); gsub(/["'\''[:space:]]/, "", v); print v; exit }' "$SRC/dist/arch/PKGBUILD")
ver="r$(git -C "$SRC" rev-list --count HEAD).$(git -C "$SRC" rev-parse --short=7 HEAD)-${rel:-1}"
echo "my own hyprland.lua" > "$H/.config/hypr/hyprland.lua"            # in the way: moved aside
ln -s /nowhere "$H/.config/kitty/kitty.conf"                          # a dangling link in the way
: > "$T/enabled/hyprpolkitagent.service"                              # legacy agent: disabled by install, restored on remove
# Stubs. pacman: -Q shellf* answers HEAD's version; -T none missing; -Qq mangowm-git installed.
cat > "$B/pacman" <<STUB
#!/bin/sh
echo "pacman \$*" >> "$T/calls"
case "\$1" in
  -Q) case "\$2" in shellf|shellf-session) echo "\$2 $ver" ;; *) exit 1 ;; esac ;;
  -Qq) [ "\$2" = mangowm-git ] && echo mangowm-git || exit 1 ;;
  -T) exit 0 ;;
  *) exit 0 ;;
esac
STUB
cat > "$B/systemctl" <<STUB
#!/bin/sh
echo "systemctl \$*" >> "$T/calls"
[ "\$1" = --user ] && shift
case "\$1" in
  is-enabled) shift; [ "\$1" = --quiet ] && shift; [ -e "$T/enabled/\$1" ] ;;
  enable|disable) c=\$1; for u; do :; done   # the unit is the last argument (after --now)
    if [ "\$c" = enable ]; then touch "$T/enabled/\$u"; else rm -f "$T/enabled/\$u"; fi ;;
  *) exit 0 ;;
esac
STUB
# sudo runs what it's given: only pacman and systemctl, both stubs here (PATH).
printf '#!/bin/sh\necho "sudo $*" >> %s/calls\nexec "$@"\n' "$T" > "$B/sudo"
printf '#!/bin/sh\necho "yay $*" >> %s/calls\n' "$T" > "$B/yay"
printf '#!/bin/sh\necho "mmsg $*" >> %s/calls\n' "$T" > "$B/mmsg"
printf '#!/bin/sh\necho "hyprctl $*" >> %s/calls\n' "$T" > "$B/hyprctl"
chmod +x "$B"/*
# Every system item is "not applied" for the stub (its check runs the stub systemctl).
run() { env HOME="$H" XDG_STATE_HOME="$H/.local/state" PATH="$B:$PATH" SHELLF_INSTALL_ANSWER=y bash "$SRC/install.sh" "$@" > "$T/out" 2>&1; }
LOG=$H/.local/state/shellf-install/install.log
cfg=$SRC/session/config

run --apply; rc=$?
check "install: exit 0" '[ $rc = 0 ]'
check "install: every config file is a link into session/config (qt6ct.conf resolved to absolute paths)" 'cd "$cfg" && for p in *; do (cd "$p" && find . -type f | sed "s|^\./||") | while read -r f; do if [ "$f" = ".config/qt6ct/qt6ct.conf" ]; then [ -f "$H/$f" ] && [ ! -L "$H/$f" ] && grep -qx "color_scheme_path=$H/.config/qt6ct/colors/shellf-light.conf" "$H/$f" && grep -qx "stylesheets=$H/.config/qt6ct/qss/shellf.qss" "$H/$f" && ! grep -q "=~/\.config/" "$H/$f" || exit 1; else [ "$(readlink -f "$H/$f")" = "$cfg/$p/$f" ] || exit 1; fi; done || exit 1; done'
check "install: no folded directory links (stow --no-folding)" '[ ! -L "$H/.config/hypr" ] && [ ! -L "$H/.config/systemd/user" ] && [ -d "$H/.config/systemd/user" ]'
check "install: the file in the way was moved aside, and logged" 'ls "$H"/.config/hypr/hyprland.lua.pre-shellf-* >/dev/null && grep -q "^my own" "$H"/.config/hypr/hyprland.lua.pre-shellf-* && grep -qP "\tbackup\t$H/.config/hypr/hyprland.lua\t" "$LOG"'
check "install: the dangling link in the way was moved aside" '[ -L "$(ls -d "$H"/.config/kitty/kitty.conf.pre-shellf-*)" ]'
check "install: the four system items asked and applied through sudo, and logged (greetd replaces ly)" '[ "$(grep -c "^sudo systemctl enable" "$T/calls")" = 4 ] && [ "$(grep -cP "\tsystem\t" "$LOG")" = 4 ] && [ -e "$T/enabled/greetd.service" ] && [ ! -e "$T/enabled/ly@tty2.service" ]'
check "install: user units enabled and logged (swayidle, shellf, lxqt-policykit, awww, cliphist; mako D-Bus only; waybar failover only)" 'for u in swayidle.service shellf.service lxqt-policykit.service awww.service cliphist.service; do [ -e "$T/enabled/$u" ] && grep -qP "\tunit\t$u$" "$LOG" || exit 1; done && [ ! -e "$T/enabled/swaync.service" ] && [ ! -e "$T/enabled/mako.service" ] && [ ! -e "$T/enabled/waybar.service" ] && [ -L "$H/.config/systemd/user/waybar.service" ]'
check "install: conflicting legacy hyprpolkitagent.service disabled and logged" '[ ! -e "$T/enabled/hyprpolkitagent.service" ] && grep -qP "\tdisabled_unit\thyprpolkitagent\.service$" "$LOG"'
check "install: the wallpapers folder created empty, and logged" '[ -d "$H/.config/shellf/wallpapers" ] && [ -z "$(ls -A "$H/.config/shellf/wallpapers")" ] && grep -qP "\tdir\t$H/.config/shellf/wallpapers$" "$LOG"'
check "install: says where to put wallpapers" 'grep -q "no wallpapers yet: put images in $H/.config/shellf/wallpapers" "$T/out"'
check "install: nothing from the AUR, no build, no pacman -U/-S" '! grep -qE "^yay|pacman -U|pacman -S|build-package" "$T/calls"'
grep -q "yay -S --needed mangowm-git" "$T/out"; check "install: prints the AUR install command" '[ $? = 0 ]'

: > "$T/calls"; lines=$(wc -l < "$LOG")
run --apply; rc=$?
check "install twice: exit 0, nothing to do, nothing logged, no sudo" '[ $rc = 0 ] && grep -qx "nothing to do" "$T/out" && [ "$(wc -l < "$LOG")" = "$lines" ] && ! grep -q "^sudo" "$T/calls"'

# Runtime dark/light theme sync: replaces qt6ct.conf and repoints swaylock/rofi/waybar/mango/hypr symlinks.
# Re-running install.sh --apply must remain idempotent and keep the active dark selection.
env -u MANGO_INSTANCE_SIGNATURE -u HYPRLAND_INSTANCE_SIGNATURE PATH="$B:$PATH" XDG_CONFIG_HOME="$H/.config" sh "$SRC/model/lib/sync-theme.sh" dark
: > "$T/calls"
run --apply; rc=$?
check "install after runtime dark sync: idempotent, no backups, keeps dark selection" '[ $rc = 0 ] && grep -qx "nothing to do" "$T/out" && [ "$(wc -l < "$LOG")" = "$lines" ] && [ "$(readlink "$H/.config/swaylock/config")" = "config-dark" ] && [ "$(readlink "$H/.config/rofi/colors.rasi")" = "colors-dark.rasi" ] && [ "$(readlink "$H/.config/waybar/colors.css")" = "colors-dark.css" ] && [ "$(readlink "$H/.config/mango/colors.conf")" = "colors-dark.conf" ] && [ "$(readlink "$H/.config/hypr/colors.lua")" = "colors-dark.lua" ] && [ -L "$H/.config/xdg-desktop-portal/portals.conf" ] && [ -L "$H/.config/xdg-desktop-portal/hyprland-portals.conf" ] && grep -q "shellf-dark\.conf" "$H/.config/qt6ct/qt6ct.conf" && [ "$(find "$H" -name "*.pre-shellf-*" | wc -l)" = 2 ]'

# Runtime token regeneration (--regen): replaces variant files as regular files without mutating stow repo.
node --input-type=module -e '
import { readFileSync } from "node:fs";
import { serializeBundle } from "'"$SRC"'/model/externalThemes.mjs";
const t = JSON.parse(readFileSync("'"$SRC"'/presentation/ui/tokens.json", "utf8"));
t.schemes.dark.color.notice = "#00AA88";
t.schemes.dark.color.accent = "#22CC99";
process.stdout.write(serializeBundle(t).bundle);
' | env -u MANGO_INSTANCE_SIGNATURE -u HYPRLAND_INSTANCE_SIGNATURE PATH="$B:$PATH" XDG_CONFIG_HOME="$H/.config" sh "$SRC/model/lib/sync-theme.sh" dark --regen
: > "$T/calls"
run --apply; rc=$?
check "install after runtime token --regen: idempotent, no backups, keeps regenerated color" '[ $rc = 0 ] && grep -qx "nothing to do" "$T/out" && [ "$(wc -l < "$LOG")" = "$lines" ] && grep -q "^key-hl-color=00aa88$" "$H/.config/swaylock/config-dark" && grep -q "accent: #00AA88;" "$H/.config/rofi/colors-dark.rasi" && grep -q "@define-color accent #00AA88;" "$H/.config/waybar/colors-dark.css" && grep -q "^focus_color=0x22cc99ff$" "$H/.config/mango/colors-dark.conf" && grep -q "active_border = \"rgba(22cc99ff)\"" "$H/.config/hypr/colors-dark.lua" && [ "$(find "$H" -name "*.pre-shellf-*" | wc -l)" = 2 ]'

# Preserve a real runtime state file under $H/.local/state/shellf across --remove.
mkdir -p "$H/.local/state/shellf" && echo '{"scheme":"dark"}' > "$H/.local/state/shellf/theme.json"
: > "$T/calls"
run --remove --apply; rc=$?
check "remove: exit 0" '[ $rc = 0 ]'
check "remove: no link into session/config is left" '[ -z "$(find "$H" -type l -lname "$cfg/*")" ]'
check "remove: runtime-synced theme files removed cleanly" '[ ! -e "$H/.config/swaylock/config" ] && [ ! -L "$H/.config/swaylock/config" ] && [ ! -e "$H/.config/swaylock/config-dark" ] && [ ! -e "$H/.config/rofi/colors.rasi" ] && [ ! -L "$H/.config/rofi/colors.rasi" ] && [ ! -e "$H/.config/rofi/colors-dark.rasi" ] && [ ! -e "$H/.config/waybar/colors.css" ] && [ ! -L "$H/.config/waybar/colors.css" ] && [ ! -e "$H/.config/waybar/colors-dark.css" ] && [ ! -e "$H/.config/mango/colors.conf" ] && [ ! -L "$H/.config/mango/colors.conf" ] && [ ! -e "$H/.config/mango/colors-dark.conf" ] && [ ! -e "$H/.config/hypr/colors.lua" ] && [ ! -L "$H/.config/hypr/colors.lua" ] && [ ! -e "$H/.config/hypr/colors-dark.lua" ] && [ ! -e "$H/.config/qt6ct/qt6ct.conf" ]'
check "remove: the moved-aside files are back" 'grep -qx "my own hyprland.lua" "$H/.config/hypr/hyprland.lua" && [ "$(readlink "$H/.config/kitty/kitty.conf")" = /nowhere ] && [ -z "$(find "$H" -name "*.pre-shellf-*")" ]'
check "remove: session units disabled and legacy hyprpolkitagent.service restored" 'for u in swayidle.service shellf.service lxqt-policykit.service awww.service cliphist.service; do [ ! -e "$T/enabled/$u" ] || exit 1; done && [ -e "$T/enabled/hyprpolkitagent.service" ]'
check "remove: the four system items undone through sudo (greetd disabled)" '[ "$(grep -c "^sudo systemctl disable" "$T/calls")" = 4 ] && [ ! -e "$T/enabled/greetd.service" ]'
check "remove: pacman -Rns shellf-session shellf" 'grep -qx "sudo pacman -Rns shellf-session shellf" "$T/calls"'
check "remove: says the AUR package is left" 'grep -q "AUR package left installed: mangowm-git" "$T/out"'
check "remove: the log moved aside" '[ ! -f "$LOG" ] && ls "$LOG".removed-* >/dev/null'
check "remove: the empty wallpapers folder removed" '[ ! -e "$H/.config/shellf/wallpapers" ]'
check "remove: shellf's own state file preserved" '[ -f "$H/.local/state/shellf/theme.json" ]'
rm -rf "$H/.local/state/shellf"

: > "$T/calls"
run --remove --apply; rc=$?
check "remove twice: exit 0, no unlink, no sudo but the package removal" '[ $rc = 0 ] && ! grep -q "^do    unlink" "$T/out" && [ -z "$(grep "^sudo" "$T/calls" | grep -v "pacman -Rns")" ]'

# The wallpapers folder holds the user's images: --remove never deletes it when it has files.
run --apply >/dev/null; echo image > "$H/.config/shellf/wallpapers/forest.jpg"
run --remove --apply; rc=$?
check "remove: a wallpapers folder with images is kept, and says so" '[ $rc = 0 ] && [ -f "$H/.config/shellf/wallpapers/forest.jpg" ] && grep -q "kept $H/.config/shellf/wallpapers: it has files" "$T/out"'
rm -rf "$H/.config/shellf/wallpapers"

# ---- --dev: the configs plus the ~/.local/bin/shellf shim for a live worktree; no packages,
# no system steps. The shim runs the worktree's dist/shellf; a recording qs shows where.
LIVE=$T/live; mkdir -p "$LIVE/dist" "$LIVE/scripts"
cp "$SRC/dist/shellf" "$LIVE/dist/shellf"; printf '#!/bin/sh\necho "lock-cmd in $(dirname "$0")"\n' > "$LIVE/scripts/lock-cmd"
printf '#!/bin/sh\necho "qs $*" >> %s/qs.log\n' "$T" > "$B/qs"; chmod +x "$B/qs"
echo "my own hyprland.lua" > "$H/.config/hypr/hyprland.lua"
: > "$T/calls"; rm -f "$T/enabled/"*
rund() { env HOME="$H" XDG_STATE_HOME="$H/.local/state" PATH="$B:$PATH" SHELLF_LIVE_TREE="$LIVE" SHELLF_INSTALL_ANSWER=y bash "$SRC/install.sh" --dev "$@" > "$T/out" 2>&1; }
rund --apply; rc=$?
check "dev: exit 0; the shim is a link into session/dev" '[ $rc = 0 ] && [ "$(readlink -f "$H/.local/bin/shellf")" = "$SRC/session/dev/shellf-dev/.local/bin/shellf" ]'
check "dev: the configs are linked too, the file in the way moved aside" '[ "$(readlink -f "$H/.config/hypr/hyprland.lua")" = "$cfg/hypr/.config/hypr/hyprland.lua" ] && ls "$H"/.config/hypr/hyprland.lua.pre-shellf-* >/dev/null'
check "dev: no packages, no AUR, no system step (no sudo at all)" '! grep -qE "^sudo|^yay|build-package" "$T/calls"'
check "dev: says ~/.local/bin is on MangoWC PATH" 'grep -q "MangoWC: config.conf binds and environment.d/10-shellf.conf put ~/.local/bin first on PATH" "$T/out"'
B_MIN=$T/bin-min; mkdir -p "$B_MIN"
for t in sh bash awk cat cmp cut date dirname find grep head id ln ls mkdir mv pgrep printf readlink rm rmdir sed sort stat tac tr wc; do
    p=$(command -v "$t") && ln -sf "$p" "$B_MIN/$t"
done
for t in pacman systemctl sudo yay stow qs git; do
    p=$(command -v "$t" 2>/dev/null || true)
    [ -e "$B/$t" ] && p="$B/$t"
    [ -n "$p" ] && ln -sf "$p" "$B_MIN/$t"
done
env HOME="$H" XDG_STATE_HOME="$H/.local/state" PATH="$B_MIN" SHELLF_LIVE_TREE="$LIVE" bash "$SRC/install.sh" --dev > "$T/out-min" 2>&1
check "dev: notes missing externalized session tools when absent" 'grep -q "session tools not on PATH.*mako (mako)" "$T/out-min"'
HOME="$H" SHELLF_LIVE_TREE="$LIVE" PATH="$B:$PATH" "$H/.local/bin/shellf" ipc call shellf cheatsheet
check "dev: the shim talks to the live worktree (qs ipc -p <live>)" 'grep -qx "qs ipc -p $LIVE call shellf cheatsheet" "$T/qs.log"'
check "dev: \`shellf lock\` runs the worktree's lock-cmd" '[ "$(HOME="$H" SHELLF_LIVE_TREE="$LIVE" "$H/.local/bin/shellf" lock)" = "lock-cmd in $LIVE/scripts" ]'
check "dev: no worktree → the shim says so, exit 127" '{ HOME="$H" SHELLF_LIVE_TREE=/nowhere "$H/.local/bin/shellf" lock 2>/dev/null; [ $? = 127 ]; }'
: > "$T/calls"
rund --apply; rc=$?
check "dev twice: nothing to do" '[ $rc = 0 ] && grep -qx "nothing to do" "$T/out"'
rund --remove --apply; rc=$?
check "dev remove: shim and links gone, the original back, no pacman" '[ $rc = 0 ] && [ ! -e "$H/.local/bin/shellf" ] && [ -z "$(find "$H" -type l -lname "$SRC/session/*")" ] && grep -qx "my own hyprland.lua" "$H/.config/hypr/hyprland.lua" && ! grep -q "pacman -Rns" "$T/calls"'

run; rc=$?
check "dry run changes nothing (no state, no links)" '[ $rc = 0 ] && [ ! -f "$LOG" ] && [ -z "$(find "$H" -type l -lname "$cfg/*")" ]'

# Failure paths: partial --remove failure exits non-zero and keeps install.log; failed stow restores managed theme files.
run --apply >/dev/null
printf '#!/bin/sh\n[ "$1" = --user ] && [ "$2" = disable ] && exit 1\nexec "%s/systemctl" "$@"\n' "$B" > "$B/systemctl-fail"
chmod +x "$B/systemctl-fail"
B_FAIL=$T/bin-fail; mkdir -p "$B_FAIL"
cp -a "$B"/* "$B_FAIL/"
mv -f "$B_FAIL/systemctl-fail" "$B_FAIL/systemctl"
env HOME="$H" XDG_STATE_HOME="$H/.local/state" PATH="$B_FAIL:$PATH" SHELLF_INSTALL_ANSWER=y bash "$SRC/install.sh" --remove --apply > "$T/out-failrm" 2>&1; rc=$?
check "remove partial failure: exits non-zero and retains install.log" '[ $rc != 0 ] && [ -f "$LOG" ]'

# Failed stow preserves runtime-synced qt6ct.conf instead of losing it in EXIT temp cleanup.
run --apply >/dev/null 2>&1 || true
env PATH="$B:$PATH" XDG_CONFIG_HOME="$H/.config" sh "$SRC/model/lib/sync-theme.sh" dark
printf '#!/bin/sh\nexit 1\n' > "$B_FAIL/stow"
chmod +x "$B_FAIL/stow"
cp -a "$B/systemctl" "$B_FAIL/systemctl"
echo "extra" >> "$H/.config/qt6ct/qt6ct.conf"
rm -f "$H/.config/hypr/hyprland.lua"
echo "conflict" > "$H/.config/hypr/hyprland.lua"
env HOME="$H" XDG_STATE_HOME="$H/.local/state" PATH="$B_FAIL:$PATH" SHELLF_INSTALL_ANSWER=y bash "$SRC/install.sh" --apply > "$T/out-failstow" 2>&1; rc=$?
check "stow failure: exits non-zero without deleting preserved runtime qt6ct.conf" '[ $rc != 0 ] && [ -f "$H/.config/qt6ct/qt6ct.conf" ] && grep -q "extra" "$H/.config/qt6ct/qt6ct.conf"'

printf '%s checks, %s\n' "$n" "$([ $fail = 0 ] && echo pass || echo FAIL)"
exit $fail
