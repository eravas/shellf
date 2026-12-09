#!/bin/sh
# Tests the installed layout (dist/install-tree.sh), the /usr/bin/shellf wrapper, lock-cmd
# finding its own tree, and a real makepkg build of the committed HEAD (scripts/build-package)
# whose package must hold exactly the layout's files. Root is never needed; nothing is installed.
#   tests/scripts/package.sh      Exit 0 = pass, 1 = a check failed, 2 = setup error.
set -u
SRC=$(cd "$(dirname "$0")/../.." && pwd)
T=$(mktemp -d "${TMPDIR:-/tmp}/shellf-package-test.XXXXXX") || exit 2
trap 'rm -rf "$T"' EXIT
fail=0; n=0
ok()  { n=$((n + 1)); printf 'ok   %s\n' "$1"; }
bad() { n=$((n + 1)); fail=1; printf 'FAIL %s\n' "$1"; [ -n "${2:-}" ] && printf '     %s\n' "$2"; }
check() { if eval "$2"; then ok "$1"; else bad "$1" "condition: $2"; fi; }

# ---- the layout, from the working tree
D=$T/dest
sh "$SRC/dist/install-tree.sh" "$SRC" "$D" || { echo "install-tree failed"; exit 2; }
(cd "$D" && find . -type f | sed 's|^\./||' | sort) > "$T/layout.txt"
check "layout: everything under usr/ (nothing in /etc, nothing in a home)" '! grep -qv "^usr/" "$T/layout.txt"'
check "layout: the QML tree, the wrapper, the unit, lock-cmd" 'for f in usr/share/shellf/shell.qml usr/share/shellf/greeter.qml usr/share/shellf/presentation/ui/Greeter.qml usr/share/shellf/presentation/ui/GreeterScene.qml usr/bin/shellf usr/lib/systemd/user/shellf.service usr/share/shellf/scripts/lock-cmd usr/share/shellf/model/lib/scoped-launch.sh usr/share/shellf/presentation/common/shadow.png; do grep -qx "$f" "$T/layout.txt" || exit 1; done'
check "layout: docs (README, config reference, example, architecture)" 'for f in README.md config.md config.example.json architecture.md; do grep -qx "usr/share/doc/shellf/$f" "$T/layout.txt" || exit 1; done'
check "layout: the licence texts" 'grep -qx usr/share/licenses/shellf/LICENSE "$T/layout.txt" && grep -qx usr/share/licenses/shellf/LICENSE-GPL "$T/layout.txt"'
check "layout: vendored font with its OFL, the licence also under licenses/, and tokens.json" 'for f in usr/share/shellf/presentation/ui/fonts/GermaniaOne-Regular.ttf usr/share/shellf/presentation/ui/fonts/OFL.txt usr/share/licenses/shellf/OFL-GermaniaOne.txt usr/share/shellf/presentation/ui/tokens.json; do grep -qx "$f" "$T/layout.txt" || exit 1; done'
check "PKGBUILD: ttf-ibm-plex is a hard dependency; OFL-1.1 among the licences" 'grep -qE "^  ttf-ibm-plex( |$)" "$SRC/dist/arch/PKGBUILD" && grep -q "OFL-1.1" "$SRC/dist/arch/PKGBUILD"'
check "layout: no tests, no dev scripts, no agent notes" '! grep -qE "^usr/share/shellf/(tests|docs|dist)/|/(promote|rollback|check-live)$|CLAUDE.md" "$T/layout.txt"'
check "layout: nothing from session/ or install.sh (the session's configs are the install script's)" '! grep -qE "^usr/share/shellf/session/|/install\.sh$|hyprland\.lua|swayidle|kitty\.conf|/config\.conf$" "$T/layout.txt"'
check "layout: every QML/JS file of the tree is installed" '[ "$(cd "$SRC" && find config contract model presentation -type f | wc -l)" = "$(grep -cE "^usr/share/shellf/(config|contract|model|presentation)/" "$T/layout.txt")" ]'
check "layout: executables 755 (wrapper, lock-cmd, lib scripts), the rest 644" '[ "$(stat -c %a "$D/usr/bin/shellf")" = 755 ] && [ "$(stat -c %a "$D/usr/share/shellf/scripts/lock-cmd")" = 755 ] && [ "$(stat -c %a "$D/usr/share/shellf/model/lib/scoped-launch.sh")" = 755 ] && [ "$(stat -c %a "$D/usr/share/shellf/model/lib/sync-theme.sh")" = 755 ] && [ "$(stat -c %a "$D/usr/share/shellf/shell.qml")" = 644 ] && [ "$(stat -c %a "$D/usr/share/shellf/greeter.qml")" = 644 ]'
check "unit: runs /usr/bin/shellf, no worktree path" 'grep -qx "ExecStart=/usr/bin/shellf" "$D/usr/lib/systemd/user/shellf.service" && ! grep -q "shellf-live" "$D/usr/lib/systemd/user/shellf.service"'

# ---- the wrapper and lock-cmd, with a recording qs
mkdir -p "$T/bin"
printf '#!/bin/sh\necho "qs $*" >> %s/qs.log\ncase "$*" in *"call shellf lock"*) echo locking ;; esac\n' "$T" > "$T/bin/qs"; chmod +x "$T/bin/qs"
PATH="$T/bin:$PATH" sh "$D/usr/bin/shellf"
check "wrapper: no argument → qs -n --no-color -p /usr/share/shellf" 'grep -qx "qs -n --no-color -p /usr/share/shellf" "$T/qs.log"'
PATH="$T/bin:$PATH" sh "$D/usr/bin/shellf" ipc call shellf cheatsheet
check "wrapper: ipc → qs ipc -p /usr/share/shellf …" 'grep -qx "qs ipc -p /usr/share/shellf call shellf cheatsheet" "$T/qs.log"'
PATH="$T/bin:$PATH" SHELLF_ROOT=/x/checkout sh "$D/usr/bin/shellf" ipc call shellf dump
check "wrapper: SHELLF_ROOT points it at another tree" 'grep -qx "qs ipc -p /x/checkout call shellf dump" "$T/qs.log"'
check "wrapper: --help, and an unknown argument → 2" 'sh "$D/usr/bin/shellf" --help | grep -q "shellf ipc" && { sh "$D/usr/bin/shellf" bogus 2>/dev/null; [ $? = 2 ]; }'
check "wrapper: tokens → the installed tokens.json, or SHELLF_TOKENS_PATH" '[ "$(sh "$D/usr/bin/shellf" tokens)" = /usr/share/shellf/presentation/ui/tokens.json ] && [ "$(SHELLF_TOKENS_PATH=/t.json sh "$D/usr/bin/shellf" tokens)" = /t.json ] && [ -f "$D/usr/share/shellf/presentation/ui/tokens.json" ]'
# `shellf ipc call` exit codes (Stage 10e): qs ipc exits 0 for refused and invalid calls too,
# so the wrapper reads the reply. A stub qs that answers with whatever $T/reply says.
mkdir -p "$T/bin2"
printf '#!/bin/sh\n[ -f %s/noinst ] && { echo "No instance found"; exit 255; }\ncat %s/reply\n' "$T" "$T" > "$T/bin2/qs"; chmod +x "$T/bin2/qs"
ipcrc() { printf '%s\n' "$1" > "$T/reply"; PATH="$T/bin2:$PATH" sh "$D/usr/bin/shellf" ipc call shellf x >/dev/null; echo $?; }
check "wrapper: ipc call → 0 on a reply, 1 on refused, 2 on an invalid call" '[ "$(ipcrc ok)" = 0 ] && [ "$(ipcrc "")" = 0 ] && [ "$(ipcrc refused)" = 1 ] && [ "$(ipcrc "refused: no PAM")" = 1 ] && [ "$(ipcrc "Function not found.")" = 2 ] && [ "$(ipcrc "Target not found.")" = 2 ] && [ "$(ipcrc "Too few arguments provided (1 required but 0 were provided.)")" = 2 ]'
: > "$T/noinst"
check "wrapper: ipc call → qs's own code when no shell answers (255)" '[ "$(ipcrc ok)" = 255 ]'
rm -f "$T/noinst"
check "wrapper: the reply is still printed" '[ "$(printf "refused: x\n" > "$T/reply"; PATH="$T/bin2:$PATH" sh "$D/usr/bin/shellf" ipc call shellf x)" = "refused: x" ]'
# lock-cmd also waits for the confirmed marker (Stage 10e): a confirmed one is already there.
mkdir -p "$T/run" && echo locked > "$T/run/locked"
PATH="$T/bin:$PATH" SHELLF_RUNTIME_DIR="$T/run" sh "$D/usr/share/shellf/scripts/lock-cmd"; rc=$?
check "lock-cmd (installed): asks the tree it lives in, exit 0 on a confirmed lock" '[ $rc = 0 ] && grep -qx "qs ipc -p $D/usr/share/shellf call shellf lock" "$T/qs.log"'
PATH="$T/bin:$PATH" SHELLF_RUNTIME_DIR="$T/run" SHELLF_ROOT="$D/usr/share/shellf" sh "$D/usr/bin/shellf" lock; rc=$?
check "wrapper: \`shellf lock\` runs the tree's lock-cmd (the session configs call only this)" '[ $rc = 0 ] && [ "$(grep -cx "qs ipc -p $D/usr/share/shellf call shellf lock" "$T/qs.log")" = 2 ]'

# ---- a real build of the committed HEAD
if command -v makepkg >/dev/null 2>&1; then
    before=$(git -C "$SRC" status --porcelain)
    pkg=$(TMPDIR=$T sh "$SRC/scripts/build-package" "$T/out" 2>"$T/build.err")
    check "build: makepkg made a package" '[ -f "$pkg" ]' || cat "$T/build.err"
    check "build: the repository is untouched (pkgver line, no src/ or pkg/)" '[ "$(git -C "$SRC" status --porcelain)" = "$before" ]'
    if [ -f "$pkg" ]; then
        # The package is HEAD's; compare it with HEAD's layout, not the working tree's.
        H=$T/head; mkdir -p "$H"; git -C "$SRC" archive HEAD | tar -x -C "$H"
        if [ -f "$H/dist/install-tree.sh" ]; then
            sh "$H/dist/install-tree.sh" "$H" "$T/headdest" && (cd "$T/headdest" && find . -type f | sed 's|^\./||' | sort) > "$T/headlayout.txt"
            tar -tf "$pkg" | grep -vE '^\.(PKGINFO|BUILDINFO|MTREE|INSTALL)$' | grep -v '/$' | sort > "$T/pkg.txt"
            check "build: the package holds exactly install-tree's files (+ metadata)" 'cmp -s "$T/pkg.txt" "$T/headlayout.txt"' || diff "$T/pkg.txt" "$T/headlayout.txt" | head
        else
            ok "build: HEAD predates install-tree.sh (layout compared after the commit)"
        fi
        pkgrel=$(awk -F= '/^pkgrel=/{ v=$2; sub(/#.*/, "", v); gsub(/["'\''[:space:]]/, "", v); print v; exit }' "$SRC/dist/arch/PKGBUILD")
        check "build: .INSTALL carries the messages, the version is r<count>.<hash>" 'tar -tf "$pkg" | grep -qx ".INSTALL" && tar -xOf "$pkg" .PKGINFO | grep -qE "^pkgver = r[0-9]+\.[0-9a-f]{7}-${pkgrel:-1}$"'
        check "build: depends on quickshell, systemd, pam; udisks2 and swaylock only optional" 'tar -xOf "$pkg" .PKGINFO | grep -qx "depend = quickshell" && tar -xOf "$pkg" .PKGINFO | grep -qx "depend = systemd" && tar -xOf "$pkg" .PKGINFO | grep -qx "depend = pam" && tar -xOf "$pkg" .PKGINFO | grep -q "^optdepend = swaylock" && tar -xOf "$pkg" .PKGINFO | grep -q "^optdepend = udisks2" && ! tar -xOf "$pkg" .PKGINFO | grep -qxE "depend = (swaylock|udisks2)"'
    fi
    # The meta-package: only checked if dist/arch/session/PKGBUILD lives in this tree.
    if [ -f "$SRC/dist/arch/session/PKGBUILD" ]; then
    spkg=$(TMPDIR=$T sh "$SRC/scripts/build-package" --pkgbuild "$SRC/dist/arch/session" "$T/out" 2>"$T/sbuild.err")
    check "session: makepkg made shellf-session" '[ -f "$spkg" ] && case $(basename "$spkg") in shellf-session-r*) true ;; *) false ;; esac' || cat "$T/sbuild.err"
    if [ -f "$spkg" ]; then
        check "session: no files (only .PKGINFO, .BUILDINFO, .MTREE)" '[ -z "$(tar -tf "$spkg" | grep -vxE "\.(PKGINFO|BUILDINFO|MTREE)")" ]'
        spkgrel=$(awk -F= '/^pkgrel=/{ v=$2; sub(/#.*/, "", v); gsub(/["'\''[:space:]]/, "", v); print v; exit }' "$SRC/dist/arch/session/PKGBUILD")
        check "session: depends on shellf, the version is r<count>.<hash>" 'tar -xOf "$spkg" .PKGINFO | grep -qx "depend = shellf" && tar -xOf "$spkg" .PKGINFO | grep -qE "^pkgver = r[0-9]+\.[0-9a-f]{7}-${spkgrel:-1}$"'
        # AUR packages never in depends= (it must install with no AUR packages).
        aur=$(grep -vE "^\s*(#|$)" "$SRC/dist/arch/session/aur.txt" | awk '{print $1}')
        check "session: no AUR package (aur.txt) in depends" 'for a in $aur; do tar -xOf "$spkg" .PKGINFO | grep -qx "depend = $a" && exit 1; done; true'
        check "session: nothing shellf already depends on" 'for d in $(tar -xOf "$pkg" .PKGINFO | sed -n "s/^depend = //p"); do tar -xOf "$spkg" .PKGINFO | grep -qx "depend = $d" && exit 1; done; true'
        check "session: depends on Qt6/Wayland + Settings portal + rofi/cliphist/waybar/greetd packages and drops hyprpolkitagent/thunar/swaync/pavucontrol/satty/fuzzel/ly" 'for p in lxqt-policykit mako pcmanfm-qt qt6ct gvfs xdg-desktop-portal-lxqt xdg-desktop-portal-wlr xdg-desktop-portal-gtk gsettings-desktop-schemas pavucontrol-qt flameshot rofi cliphist wl-clipboard waybar greetd cage; do tar -xOf "$spkg" .PKGINFO | grep -qx "depend = $p" || exit 1; done; for p in hyprpolkitagent thunar swaync pavucontrol satty fuzzel ly; do tar -xOf "$spkg" .PKGINFO | grep -qx "depend = $p" && exit 1; done; true'
    fi
    fi
    check "build: the repository is still untouched" '[ "$(git -C "$SRC" status --porcelain)" = "$before" ]'
else
    ok "build: makepkg not installed (skipped)"
fi

printf '%s checks, %s\n' "$n" "$([ $fail = 0 ] && echo pass || echo FAIL)"
exit $fail
