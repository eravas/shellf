#!/bin/sh
# Static checks, about 20 s. Exit 0 = pass, 1 = a check failed.
#   tests/static.sh            while working: a generated file that is out of date is only mentioned
#   tests/static.sh --strict   before a promotion: it fails
cd "$(dirname "$0")/.." || exit 2
STRICT=0; [ "${1:-}" = --strict ] && STRICT=1
fail=0
tmp_out=""
rt=""
cleanup() { rm -rf -- "${tmp_out:-}" "${rt:-}"; }
trap cleanup EXIT
trap 'exit 143' TERM
trap 'exit 130' INT
trap 'exit 129' HUP
say() { printf '%s\n' "$*"; }

# Layer check: presentation reads Contract objects only.
hits=$(grep -rnE '^\s*import\s+(Quickshell\.(Services|Networking|Hyprland|WindowManager|Bluetooth)|"[^"]*model[/"])' presentation/ || true)
if [ -n "$hits" ]; then say "FAIL layer: presentation imports a service or model/:"; say "$hits"; fail=1; else say "ok   layer (presentation/)"; fi
hits=$(grep -rnE 'presentation/|skins/' model/ | grep -vE '^\S+:[0-9]+:\s*//' || true)
if [ -n "$hits" ]; then say "FAIL layer: model/ references presentation/ or skins/:"; say "$hits"; fail=1; else say "ok   layer (model/ has no presentation/ or skins/ references)"; fi

# presentation/common/ is behaviour shared across views: it imports no look or ui,
# and has no colours or type sizes of its own.
hits=$(grep -rnE '^\s*import\s+"[^"]*(ui|model)[^"]*"' presentation/common/ || true)
if [ -n "$hits" ]; then say "FAIL layer: presentation/common imports ui or model/:"; say "$hits"; fail=1; else say "ok   layer (common/ imports no ui or model)"; fi
hits=$(grep -rnE '"#[0-9A-Fa-f]{3,8}"|Qt\.(rgba|hsla|hsva|color)\(|color:\s*"|pixelSize|skins/' presentation/common/ | grep -vE '^\S+:[0-9]+:\s*//' || true)
if [ -n "$hits" ]; then say "FAIL layer: presentation/common has a colour, a type size or a skin path:"; say "$hits"; fail=1; else say "ok   layer (common/ has no colours or sizes)"; fi

# Pure modules: no Qt.*, no QML imports, no object spread (Qt 6.12's QML engine rejects it).
mjs=$(find model config contract presentation -name '*.mjs')
hits=$(grep -nE '\bQt\.|^\s*import\s+(Qt|Quickshell)' $mjs | grep -vE '^\S+:[0-9]+:\s*//' || true)
if [ -n "$hits" ]; then say "FAIL pure: .mjs uses Qt or a QML import:"; say "$hits"; fail=1; else say "ok   pure (no Qt.*)"; fi
hits=$(grep -nE '(\{|\.\.\.|,)\s*\.\.\.[A-Za-z_(]|^\s*\.\.\.[A-Za-z_(]' $mjs | grep -vE '^\S+:[0-9]+:\s*//' || true)
if [ -n "$hits" ]; then say "FAIL pure: object spread in .mjs:"; say "$hits"; fail=1; else say "ok   pure (no object spread)"; fi

# No rest animation: repeating running Timers and infinite animations need a "rest-ok:" comment.
hits=$(grep -rnE 'repeat:\s*true|loops:\s*Animation\.Infinite' --include='*.qml' . | grep -v 'rest-ok:' || true)
if [ -n "$hits" ]; then say "FAIL rest: repeating timer or infinite animation:"; say "$hits"; fail=1; else say "ok   rest (no repeating timers/animations)"; fi

# The headless specs say what they mean ("volume", "window:<key>"), never how it looks or where it is:
# no tokens, no colours, no literal coordinates. `run.sh --restyle` is the proof; this is the reminder.
hits=$(grep -nE 'tokens\.json|TOKENS\.|"#[0-9a-fA-F]{6}"|pointer\.(click|move)\(\{ *x: *[0-9]|tiles\[[0-9]|regions\[[0-9]' tests/headless/specs/*.mjs | grep -vE '/(config|palette)\.mjs:' || true)
if [ -n "$hits" ]; then say "FAIL specs: a headless spec depends on looks or a layout:"; say "$hits"; fail=1; else say "ok   specs (no looks, no layout)"; fi

uiqml=$(find presentation/ui -name '*.qml')

# Window/UI views draw only. No view reaches the polkit agent, PAM, an auth flow,
# the polkit model, or udisksctl (the hosts keep those).
hits=$(grep -nE 'PamContext|PolkitAgent|AuthFlow|PolkitModel|udisksctl' $uiqml | grep -vE '^\S+:[0-9]+:\s*//' || true)
if [ -n "$hits" ]; then say "FAIL views: a ui view reaches auth, the polkit model, or udisksctl:"; say "$hits"; fail=1; else say "ok   views (no auth, polkit model or udisksctl in ui views)"; fi

# Compositor-specific code (Quickshell.Hyprland, hyprctl, Hyprland.dispatch) lives only in
# model/compositor/ and LayoutModel.
hits=$(grep -rnE 'Quickshell\.Hyprland|hyprctl|Hyprland\.dispatch' presentation contract *.qml | grep -vE '^\S+:[0-9]+:\s*//' || true)
hits2=$(grep -rnE 'Quickshell\.Hyprland|hyprctl|Hyprland\.dispatch' model --include='*.qml' --include='*.mjs' | grep -vE '^model/(compositor/|LayoutModel\.qml)' | grep -vE '^\S+:[0-9]+:\s*//' || true)
if [ -n "$hits$hits2" ]; then say "FAIL compositor: Hyprland-specific code outside the adapters and the allowed models:"; say "$hits$hits2"; fail=1; else say "ok   compositor (Hyprland code only in model/compositor, LayoutModel)"; fi

# Unit tests.
tmp_out=$(mktemp "${TMPDIR:-/tmp}/shellf-node-test.XXXXXX")
if node --test tests/model/*.test.mjs tests/config/*.test.mjs tests/contract/*.test.mjs tests/presentation/*.test.mjs >"$tmp_out" 2>&1; then
    say "ok   node tests ($(grep -E '^(ℹ |# )?(tests|pass) ' "$tmp_out" | tr '\n' ' ' | sed 's/ *$//'))"
else
    say "FAIL node tests:"; tail -30 "$tmp_out"; fail=1
fi
rm -f "$tmp_out"; tmp_out=""

# scripts/promote and scripts/rollback, against a throwaway repo (about a second).
tmp_out=$(mktemp "${TMPDIR:-/tmp}/shellf-scripts-test.XXXXXX")
if tests/scripts/promote-rollback.sh >"$tmp_out" 2>&1; then
    say "ok   promote/rollback ($(tail -1 "$tmp_out"))"
else
    say "FAIL promote/rollback:"; grep -A1 '^FAIL' "$tmp_out"; fail=1
fi
rm -f "$tmp_out"; tmp_out=""

# Copies made from config/ and tokens.json. Being behind breaks nothing while a look is being tried.
if out=$(scripts/refresh --check 2>&1); then say "ok   generated files are current"
elif [ $STRICT = 1 ]; then say "FAIL generated files are out of date (run scripts/refresh):"; say "$out"; fail=1
else say "info generated files are out of date: run scripts/refresh before committing"; fi
# Colours are written once, in tokens.json (the greeter's black hand-off curtain aside).
hits=$(grep -rnE '"#[0-9a-fA-F]{3,8}"|Qt\.(rgba|hsla)\(' --include='*.qml' . | grep -v '^./tests/' | grep -v 'DRM handoff curtain' || true)
if [ -n "$hits" ]; then say "FAIL colours: written outside tokens.json:"; say "$hits"; fail=1; else say "ok   colours (none outside tokens.json)"; fi
if out=$(node tests/scripts/ui-tokens.mjs 2>&1); then say "ok   $out"; else say "FAIL $out"; fail=1; fi

# The package (Stage 9): layout, wrapper, and a makepkg build of HEAD.
tmp_out=$(mktemp "${TMPDIR:-/tmp}/shellf-package-test.XXXXXX")
if sh tests/scripts/package.sh >"$tmp_out" 2>&1; then
    say "ok   package ($(tail -1 "$tmp_out"))"
else
    say "FAIL package:"; grep -A3 '^FAIL' "$tmp_out"; fail=1
fi
rm -f "$tmp_out"; tmp_out=""

# Dependencies: every program, D-Bus service, QML module and runtime file the shipped code
# uses is in a package list, and shellf's lists name nothing unused (read-only pacman -Qo).
if out=$(bash tests/scripts/deps.sh 2>&1); then say "ok   $(echo "$out" | tail -1)"
else say "FAIL deps:"; echo "$out" | grep -E '^kind|MISSING|STALE|UNRESOLVED|^deps'; fail=1; fi


# scripts/lib/compositor.sh: the dev scripts pick the compositor as the shell does (Stage 10e).
if out=$(sh tests/scripts/compositor-lib.sh 2>&1); then say "ok   compositor lib ($(echo "$out" | tail -1))"
else say "FAIL compositor lib:"; echo "$out" | grep '^FAIL'; fail=1; fi

# shellcheck (warnings and errors) on the install script, the package scripts and the
# shell scripts shellf ships. Skipped when shellcheck isn't installed.
if command -v shellcheck >/dev/null 2>&1; then
    # SC3067: test -O is not POSIX, but every sh used here (bash, dash, busybox) has it.
    if out=$(shellcheck -S warning -e SC3067 -x scripts/build-package scripts/refresh tests/headless/run.sh dist/shellf dist/install-tree.sh \
            model/lib/*.sh tests/scripts/deps.sh \
            scripts/check-live scripts/promote scripts/rollback \
            scripts/lib/compositor.sh tests/scripts/compositor-lib.sh 2>&1); then say "ok   shellcheck (package and shipped scripts)"
    else say "FAIL shellcheck:"; echo "$out" | head -30; fail=1; fi
else
    say "info shellcheck not installed (install.sh and the shipped scripts not linted)"
fi

# qmllint: fail on hard QML Error: lines; Quickshell-specific Warnings are still tracked/reported.
QMLLINT=$(command -v qmllint || echo /usr/lib/qt6/bin/qmllint)
if [ -x "$QMLLINT" ]; then
    # -i: common/'s qmldir declares FrameMeter a singleton, brut's Tokens; qmllint doesn't read it for a file
    # given by a relative path unless told (Stage 10d).
    qout=$("$QMLLINT" -I /usr/lib/qt6/qml -i presentation/common/qmldir -i presentation/ui/qmldir $(find . -name '*.qml' -not -path './tests/*') 2>&1 || true)
    qerr=$(printf '%s\n' "$qout" | grep -cE '^Error:' || true)
    n=$(printf '%s\n' "$qout" | grep -cE '^(Warning|Error)' || true)
    if [ "$qerr" -gt 0 ]; then
        say "FAIL qmllint: $qerr hard error(s):"
        printf '%s\n' "$qout" | grep -A1 '^Error:' | head -20
        fail=1
    else
        say "info qmllint: $n warnings (0 errors; tracked, not failing)"
    fi
else
    say "info qmllint not found"
fi

exit $fail
