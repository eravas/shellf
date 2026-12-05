#!/bin/sh
# Static checks (Tier A, "always"). Exit 0 = pass, 1 = a check failed.
# Usage: tests/static.sh   (from anywhere)
cd "$(dirname "$0")/.." || exit 2
fail=0
say() { printf '%s\n' "$*"; }

# Layer check: presentation, and every skin (shipped or test), reads Contract objects only.
hits=$(grep -rnE '^\s*import\s+(Quickshell\.(Services|Networking|Hyprland|WindowManager)|"[^"]*model[/"])' presentation/ skins/ tests/skins/ || true)
if [ -n "$hits" ]; then say "FAIL layer: presentation or a skin imports a service or model/:"; say "$hits"; fail=1; else say "ok   layer (presentation, skins/, tests/skins/)"; fi

# presentation/common/ (Stage 10a) is behaviour shared by every look: it imports no skin or
# look (debug, plain, real, skins/, skin.mjs), and has no colours or type sizes of its own.
hits=$(grep -rnE '^\s*import\s+"[^"]*(debug|plain|real|skin|model)[^"]*"' presentation/common/ || true)
if [ -n "$hits" ]; then say "FAIL layer: presentation/common imports a look, a skin or model/:"; say "$hits"; fail=1; else say "ok   layer (common/ imports no look or skin)"; fi
hits=$(grep -rnE '"#[0-9A-Fa-f]{3,8}"|Qt\.(rgba|hsla|hsva|color)\(|color:\s*"|pixelSize|skins/' presentation/common/ | grep -vE '^\S+:[0-9]+:\s*//' || true)
if [ -n "$hits" ]; then say "FAIL layer: presentation/common has a colour, a type size or a skin path:"; say "$hits"; fail=1; else say "ok   layer (common/ has no colours or sizes)"; fi

# Pure modules: no Qt.*, no QML imports, no object spread (Qt 6.12's QML engine rejects it).
mjs=$(find model config contract presentation -name '*.mjs')
hits=$(grep -nE '\bQt\.|^\s*import\s+(Qt|Quickshell)' $mjs | grep -vE '^\S+:[0-9]+:\s*//' || true)
if [ -n "$hits" ]; then say "FAIL pure: .mjs uses Qt or a QML import:"; say "$hits"; fail=1; else say "ok   pure (no Qt.*)"; fi
hits=$(grep -nE '\{\s*\.\.\.|,\s*\.\.\.[A-Za-z_][A-Za-z0-9_.]*\s*\}' $mjs | grep -vE '^\S+:[0-9]+:\s*//' || true)
if [ -n "$hits" ]; then say "FAIL pure: object spread in .mjs:"; say "$hits"; fail=1; else say "ok   pure (no object spread)"; fi

# No rest animation: repeating running Timers and infinite animations need a "rest-ok:" comment.
hits=$(grep -rnE 'repeat:\s*true|loops:\s*Animation\.Infinite' --include='*.qml' . | grep -v 'rest-ok:' || true)
if [ -n "$hits" ]; then say "FAIL rest: repeating timer or infinite animation:"; say "$hits"; fail=1; else say "ok   rest (no repeating timers/animations)"; fi

# Lock screen (Stage 8): its presentation reads nothing from notifications, and never unlocks
# by itself (only the model does, on PAM's Success; WlSessionLock follows the contract).
lockfiles="presentation/LockScreen.qml presentation/debug/LockDebug.qml presentation/plain/LockPlain.qml"
# Skins (Stage 10b): a lock view may delay an unlock (host.releaseUnlock), never cause one, so
# no skin file may touch the session lock, its `locked`, or the unlock action at all.
# tests/skins/lock-escape is the containment fixture: it misuses the lock on purpose, to show
# the interfaces a lock view gets refuse it (Stage 10c).
skinqml=$(find skins tests/skins presentation/plain presentation/debug -name '*.qml' -not -path 'tests/skins/lock-escape/*')
hits=$(grep -niE 'notification' $lockfiles || true)
if [ -n "$hits" ]; then say "FAIL lock: the lock screen mentions notifications:"; say "$hits"; fail=1; else say "ok   lock (no notification content on the lock screen)"; fi
hits=$(grep -nE '\.unlock\(|locked\s*=\s*false|"unlock"' $lockfiles || true)
if [ -n "$hits" ]; then say "FAIL lock: the lock presentation unlocks by itself:"; say "$hits"; fail=1; else say "ok   lock (presentation never unlocks)"; fi
hits=$(grep -nE '\.unlock\(|\blocked\s*[:=]|"unlock"|SessionLock|\barmed\s*=|\bheld\s*[:=]' $skinqml | grep -vE '^\S+:[0-9]+:\s*//' || true)
if [ -n "$hits" ]; then say "FAIL lock: a skin touches the session lock (only hold.release() is allowed):"; say "$hits"; fail=1; else say "ok   lock (no skin can set locked or unlock)"; fi

# Stage 10d: window views and skins draw only. No view or skin file reaches the polkit agent,
# PAM, an auth flow, the polkit or lock models, or udisksctl (the hosts keep those).
viewqml=$(find skins tests/skins presentation/plain presentation/debug -name '*.qml')
hits=$(grep -nE 'PamContext|PolkitAgent|AuthFlow|PolkitModel|LockModel|udisksctl' $viewqml | grep -vE '^\S+:[0-9]+:\s*//' || true)
if [ -n "$hits" ]; then say "FAIL views: a view or skin reaches auth, the polkit or lock model, or udisksctl:"; say "$hits"; fail=1; else say "ok   views (no auth, polkit/lock model or udisksctl in views and skins)"; fi

# Stage 10d: compositor-specific code (Quickshell.Hyprland, hyprctl, Hyprland.dispatch) lives
# only in the compositor adapters (model/compositor/) and in the models that report
# unavailable without their compositor: LayoutModel (layouts) and LockModel (Caps Lock read).
# No skin, view, presentation or contract file has any.
hits=$(grep -rnE 'Quickshell\.Hyprland|hyprctl|Hyprland\.dispatch' presentation skins tests/skins contract shell.qml | grep -vE '^\S+:[0-9]+:\s*//' || true)
hits2=$(grep -rnE 'Quickshell\.Hyprland|hyprctl|Hyprland\.dispatch' model --include='*.qml' --include='*.mjs' | grep -vE '^model/(compositor/|LayoutModel\.qml|LockModel\.qml)' | grep -vE '^\S+:[0-9]+:\s*//' || true)
if [ -n "$hits$hits2" ]; then say "FAIL compositor: Hyprland-specific code outside the adapters and the allowed models:"; say "$hits$hits2"; fail=1; else say "ok   compositor (Hyprland code only in model/compositor, LayoutModel, LockModel)"; fi

# Unit tests.
if node --test "tests/model/*.test.mjs" "tests/config/*.test.mjs" "tests/contract/*.test.mjs" "tests/presentation/*.test.mjs" "tests/skins/*.test.mjs" >/tmp/shellf-node-test.$$ 2>&1; then
    say "ok   node tests ($(grep -E '^ℹ pass' /tmp/shellf-node-test.$$))"
else
    say "FAIL node tests:"; tail -30 /tmp/shellf-node-test.$$; fail=1
fi
rm -f /tmp/shellf-node-test.$$

# scripts/promote and scripts/rollback, against a throwaway repo (about a second).
if tests/scripts/promote-rollback.sh >/tmp/shellf-scripts-test.$$ 2>&1; then
    say "ok   promote/rollback ($(tail -1 /tmp/shellf-scripts-test.$$))"
else
    say "FAIL promote/rollback:"; grep -A1 '^FAIL' /tmp/shellf-scripts-test.$$; fail=1
fi
rm -f /tmp/shellf-scripts-test.$$

# scripts/cutover and scripts/uncutover, in a sandbox HOME with stubbed tools (a few seconds).
if tests/scripts/cutover-uncutover.sh >/tmp/shellf-cutover-test.$$ 2>&1; then
    say "ok   cutover/uncutover ($(tail -1 /tmp/shellf-cutover-test.$$))"
else
    say "FAIL cutover/uncutover:"; grep -A1 '^FAIL' /tmp/shellf-cutover-test.$$; fail=1
fi
rm -f /tmp/shellf-cutover-test.$$

# scripts/notify-handover and scripts/notify-undo, in a sandbox HOME with stubbed tools.
if tests/scripts/notify-handover.sh >/tmp/shellf-notify-test.$$ 2>&1; then
    say "ok   notify-handover/undo ($(tail -1 /tmp/shellf-notify-test.$$))"
else
    say "FAIL notify-handover/undo:"; grep -A1 '^FAIL' /tmp/shellf-notify-test.$$; fail=1
fi
rm -f /tmp/shellf-notify-test.$$

# lock-cmd, lock-handover and lock-undo in a sandbox HOME (Stage 8).
if sh tests/scripts/lock-handover.sh >/tmp/shellf-lock-test.$$ 2>&1; then
    say "ok   lock-handover/undo ($(tail -1 /tmp/shellf-lock-test.$$))"
else
    say "FAIL lock-handover/undo:"; grep -A1 '^FAIL' /tmp/shellf-lock-test.$$; fail=1
fi
rm -f /tmp/shellf-lock-test.$$

# The config reference and example are generated from defaults.mjs + doc.mjs (Stage 9).
if out=$(node scripts/gen-config.mjs --check 2>&1); then say "ok   config docs ($out)"; else say "FAIL config docs: $out"; fail=1; fi
if out=$(node scripts/gen-shadow.mjs --check 2>&1); then say "ok   $out"; else say "FAIL $out"; fail=1; fi
if out=$(node scripts/gen-patterns.mjs --check 2>&1); then say "ok   $out"; else say "FAIL $out"; fail=1; fi
if out=$(node tests/scripts/brut-tokens.mjs 2>&1); then say "ok   $out"; else say "FAIL $out"; fail=1; fi

# The package (Stage 9): layout, wrapper, lock-cmd, and a makepkg build of HEAD.
if sh tests/scripts/package.sh >/tmp/shellf-package-test.$$ 2>&1; then
    say "ok   package ($(tail -1 /tmp/shellf-package-test.$$))"
else
    say "FAIL package:"; grep -A3 '^FAIL' /tmp/shellf-package-test.$$; fail=1
fi
rm -f /tmp/shellf-package-test.$$

# Dependencies: every program, D-Bus service, QML module and runtime file the shipped code
# uses is in a package list, and shellf's lists name nothing unused (read-only pacman -Qo).
if out=$(bash tests/scripts/deps.sh 2>&1); then say "ok   $(echo "$out" | tail -1)"
else say "FAIL deps:"; echo "$out" | grep -E '^kind|MISSING|STALE|UNRESOLVED|^deps'; fail=1; fi

# install.sh: --apply and --remove --apply in a sandbox HOME with stubbed sudo/pacman/systemctl.
if out=$(bash tests/scripts/install-sandbox.sh 2>&1); then say "ok   install.sh sandbox ($(echo "$out" | tail -1))"
else say "FAIL install.sh sandbox:"; echo "$out" | grep -A1 '^FAIL'; fail=1; fi

# The session's compositor configs parse (Stage 10e). Neither command starts a compositor:
# `mango -c FILE -p` and `Hyprland --verify-config` only parse and exit (a throwaway runtime
# dir and no display, so nothing reaches the running session). Skipped when not installed.
rt=$(mktemp -d "${TMPDIR:-/tmp}/shellf-cfgcheck.XXXXXX")
if command -v mango >/dev/null 2>&1; then
    if out=$(env -u WAYLAND_DISPLAY -u DISPLAY XDG_RUNTIME_DIR="$rt" timeout 20 mango -c session/config/mango/.config/mango/config.conf -p 2>&1); then say "ok   mango config (mango -c … -p)"
    else say "FAIL mango config:"; echo "$out" | tail -8; fail=1; fi
    long=$(awk 'length($0) > 255 { print FILENAME ":" NR }' session/config/mango/.config/mango/config.conf)
    if [ -n "$long" ]; then say "FAIL mango config: a line over mango's 255-character limit: $long"; fail=1; fi
else say "info mango not installed (its config not checked)"; fi
if command -v Hyprland >/dev/null 2>&1; then
    out=$(env -u WAYLAND_DISPLAY -u HYPRLAND_INSTANCE_SIGNATURE XDG_RUNTIME_DIR="$rt" timeout 30 Hyprland --verify-config -c session/config/hypr/.config/hypr/hyprland.lua 2>&1)
    if echo "$out" | grep -qx 'config ok'; then say "ok   Hyprland config (Hyprland --verify-config)"
    else say "FAIL Hyprland config:"; echo "$out" | sed -n '/Config parsing result/,$p' | tail -8; fail=1; fi
else say "info Hyprland not installed (its config not checked)"; fi
rm -rf "$rt"

# Both session configs pass the whole session environment on, nothing hard-coded (Stage 10e).
if out=$(sh tests/scripts/session-env.sh 2>&1); then say "ok   session environment ($(echo "$out" | tail -1))"
else say "FAIL session environment:"; echo "$out" | grep '^FAIL'; fail=1; fi

# scripts/lib/compositor.sh: the dev scripts pick the compositor as the shell does (Stage 10e).
if out=$(sh tests/scripts/compositor-lib.sh 2>&1); then say "ok   compositor lib ($(echo "$out" | tail -1))"
else say "FAIL compositor lib:"; echo "$out" | grep '^FAIL'; fail=1; fi

# shellcheck (warnings and errors) on the install script, the package scripts and the
# shell scripts shellf ships. Skipped when shellcheck isn't installed.
if command -v shellcheck >/dev/null 2>&1; then
    if out=$(shellcheck -S warning -x install.sh scripts/build-package scripts/lock-cmd dist/shellf dist/install-tree.sh \
            model/lib/*.sh tests/scripts/deps.sh tests/scripts/install-sandbox.sh \
            scripts/check-live scripts/cutover scripts/uncutover scripts/promote scripts/rollback \
            scripts/lock-handover scripts/lock-undo scripts/notify-handover scripts/notify-undo scripts/lib/compositor.sh tests/scripts/compositor-lib.sh tests/scripts/session-env.sh 2>&1); then say "ok   shellcheck (install, package and shipped scripts)"
    else say "FAIL shellcheck:"; echo "$out" | head -30; fail=1; fi
else
    say "info shellcheck not installed (install.sh and the shipped scripts not linted)"
fi

# qmllint: Quickshell types are partly unknown to it, so report the count, don't fail.
QMLLINT=$(command -v qmllint || echo /usr/lib/qt6/bin/qmllint)
if [ -x "$QMLLINT" ]; then
    # -i: common/'s qmldir declares FrameMeter a singleton, brut's Tokens; qmllint doesn't read it for a file
    # given by a relative path unless told (Stage 10d).
    n=$("$QMLLINT" -I /usr/lib/qt6/qml -i presentation/common/qmldir -i skins/brut/qmldir $(find . -name '*.qml' -not -path './tests/*') 2>&1 | grep -cE '^(Warning|Error)')
    say "info qmllint: $n warnings (tracked, not failing)"
else
    say "info qmllint not found"
fi

exit $fail
