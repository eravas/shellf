#!/bin/bash
# Keeps the packages' dependency lists current with what shellf's shipped code uses.
#   tests/scripts/deps.sh [-v] [--tests]
# Finds every program shellf runs, every D-Bus service it talks to, every QML module it
# imports, every runtime file it reads from a package and every font a skin names (vendored
# fonts excepted); maps each to its owning package
# (pacman -Qo, read-only); then fails if
#   - a package is in none of: shellf depends / optdepends / makedepends, shellf-session
#     depends / optdepends, or BASE below, or
#   - shellf's depends/optdepends names a package nothing uses (a stale entry).
# On failure it prints a table: program or module → package → where it should go.
# --tests also reports what the test-only code (FixtureAdapter) pulls in that the shipped code doesn't.
# Shipped code = what dist/install-tree.sh installs: shell.qml, config, contract, model,
# presentation, scripts/lock-cmd, dist/shellf. Dev scripts (scripts/promote …) and
# tests aren't shipped, so they're not checked. Exit 0 = pass, 1 = fail, 2 = setup error.
set -u
SRC=$(cd "$(dirname "$0")/../.." && pwd)
cd "$SRC" || exit 2
verbose=0; tests=0
for a in "$@"; do case $a in -v) verbose=1 ;; --tests) tests=1 ;; *) echo "deps: unknown argument $a" >&2; exit 2 ;; esac; done
command -v pacman >/dev/null 2>&1 || { echo "deps: pacman not found (Arch only); skipped"; exit 0; }

# Packages from Arch's `base` that shellf uses without listing them, one comment each.
# Anything shellf uses from base that matters to it goes in depends instead.
declare -A BASE=(
    [util-linux]="owns /etc/pam.d/login, the PAM service the lock screen uses"
)

# Programs shellf may run that aren't installed on every development machine: the package
# that would provide each, so the check works without it. Add one only for a hand-off whose
# absence the model reports (an `absent` Tool).
declare -A NOT_HERE=(
    [blueman-manager]=blueman
)

# Modules that reach a service without naming it in the code: module → "dbus:<name>" or a
# file the service's package owns.
declare -A MODULE_SERVICE=(
    [Quickshell.Services.UPower]="dbus:org.freedesktop.UPower"
    [Quickshell.Networking]="dbus:org.freedesktop.NetworkManager"
    [Quickshell.Bluetooth]="dbus:org.bluez"
    [Quickshell.Services.Polkit]="dbus:org.freedesktop.PolicyKit1"
    [Quickshell.Services.Pipewire]="/usr/bin/pipewire"
    [Quickshell.Services.Greetd]="/usr/bin/greetd"
)

# D-Bus names shellf owns itself or that belong to the bus: not a dependency.
OWNED='^org\.freedesktop\.(Notifications|DBus)|^org\.kde\.StatusNotifier'

# Runtime files read from another package: file | where the code reads it (a fixed string
# that must still be in that file, so this table can't go stale silently).
RUNTIME=(
    "/etc/pam.d/login|model/LockModel.qml|\"login\""
    "/etc/security/faillock.conf|model/LockModel.qml|/etc/security/faillock.conf"
    "/usr/share/icons/Papirus/index.theme|shell.qml|IconTheme Papirus"
    "/usr/share/glib-2.0/schemas/org.gnome.desktop.interface.gschema.xml|model/ThemeModel.qml|org.gnome.desktop.interface"
)

# The session (dotfiles repo, around this submodule or $SHELLF_DOTFILES): its package list and
# portals.conf. Without it, what only the session provides is reported, not failed.
DOTFILES=
for d in "${SHELLF_DOTFILES:-}" "$SRC/.."; do [ -n "$d" ] && [ -f "$d/packages/PKGBUILD" ] && [ -d "$d/stow" ] && { DOTFILES=$(cd "$d" && pwd); break; }; done
[ -z "$DOTFILES" ] || RUNTIME+=(
    "/usr/share/xdg-desktop-portal/portals/gtk.portal|$DOTFILES/stow/xdg-desktop-portal/.config/xdg-desktop-portal/portals.conf|org.freedesktop.impl.portal.Settings=gtk"
)

shipped_files() {
    { find . -maxdepth 1 -type f -name '*.qml' | sed 's|^\./||'; echo scripts/lock-cmd; echo dist/shellf
      find config contract model presentation -type f \( -name '*.qml' -o -name '*.mjs' -o -name '*.sh' -o -name '*.json' \) \
        -not -name FixtureAdapter.qml; } | sort
}
test_files() { echo model/compositor/FixtureAdapter.qml; }

# Program names from QML/JS argv literals and from command strings inside them. An argv is
# the first string of an array passed to run/start/launch/concat or returned, assigned to
# argv/args, or held by a command/argv/terminal/fallback key; in model/*.qml also a
# lower-case key holding a command array (PowerModel's `suspend: ["systemctl", …]`; only the
# model layer runs commands, and a view's `model: ["cancel"]` is no program).
progs_js() {
    local qml=() f
    for f in "$@"; do case $f in model/*.qml) qml+=("$f") ;; esac; done
    { grep -hoE '(run\(|start\(|launch\(|concat\(|return |\b(argv|args) = |(command|argv|terminal|fallback):\s*)\[\s*"[a-z][a-z0-9_.-]*"' "$@" 2>/dev/null
      [ ${#qml[@]} -gt 0 ] && grep -hoE '^\s*[a-z]+:\s*\[\s*"[a-z][a-z0-9_.-]*"' "${qml[@]}"; } |
        grep -oE '"[a-z][a-z0-9_.-]*"$' | tr -d '"'
    sed -E 's#(^|[[:space:]])//.*$##' "$@" 2>/dev/null | grep -oE '(\b(command -v|exec) +|\$\()[a-z][a-z0-9_.-]*' | grep -oE '[a-z][a-z0-9_.-]*$'
}
# Program names in shell scripts: every word outside comments, single quotes (awk bodies) and
# double-quoted messages (a "…" with no $( in it) that is an installed program, less shell
# builtins. A program a script calls that isn't installed here is missed; the scripts call
# only base tools, systemd-run and qs.
SH_STRIP=$(cat <<'SED'
s/'[^']*'//g
s/(^|[[:space:]])#.*$//
s/"([^"$]|\$[^("])*"//g
SED
)
progs_sh() {
    sed -E "$SH_STRIP" "$@" | grep -oE '(^|[^A-Za-z0-9_$./{-])[a-z][a-z0-9_-]*' | grep -oE '[a-z][a-z0-9_-]*$' |
        grep -vxE 'if|then|else|elif|fi|for|while|until|do|done|case|esac|in|set|shift|wait|exit|return|local|read|printf|echo|cd|trap|kill|true|false|break|continue|test|command|type' |
        sort -u | while read -r w; do type -P "$w" >/dev/null && echo "$w"; done
    echo sh
}
qml_modules() { grep -hoE '^\s*import\s+[A-Z][A-Za-z0-9_.]*' "$@" 2>/dev/null | awk '{print $2}'; }
dbus_names() { grep -hoE '(org\.freedesktop|org\.bluez|net\.hadess|org\.kde)[A-Za-z0-9_.]*' "$@" 2>/dev/null | sed 's/\.$//'; }

# One item per line: kind<TAB>name<TAB>path-to-resolve (or pkg:<name> when known without pacman).
items_for() {   # $@: files
    local qml=() shs=() f
    for f in "$@"; do case $f in *.sh|scripts/*|dist/shellf) shs+=("$f") ;; *) qml+=("$f") ;; esac; done
    { [ ${#qml[@]} -gt 0 ] && progs_js "${qml[@]}"; [ ${#shs[@]} -gt 0 ] && progs_sh "${shs[@]}"; } | sort -u | while read -r p; do
        if path=$(type -P "$p"); then printf 'program\t%s\t%s\n' "$p" "$path"
        elif [ -n "${NOT_HERE[$p]:-}" ]; then printf 'program\t%s\tpkg:%s\n' "$p" "${NOT_HERE[$p]}"
        else printf 'program\t%s\t?\n' "$p"; fi
    done
    [ ${#qml[@]} -gt 0 ] && qml_modules "${qml[@]}" | sort -u | while read -r m; do
        printf 'module\t%s\t/usr/lib/qt6/qml/%s/qmldir\n' "$m" "${m//.//}"
        [ -n "${MODULE_SERVICE[$m]:-}" ] && printf 'service\t%s (via %s)\t%s\n' "${MODULE_SERVICE[$m]#dbus:}" "$m" "${MODULE_SERVICE[$m]}"
    done
    [ ${#qml[@]} -gt 0 ] && dbus_names "${qml[@]}" | grep -vE "$OWNED" | sort -u | while read -r n; do printf 'service\t%s\tdbus:%s\n' "$n" "$n"; done
}

# dbus:<name> → the package file that declares it (longest prefix that has one).
dbus_file() {
    local n=$1 d f
    while [ -n "$n" ]; do
        for d in system-services services; do f=/usr/share/dbus-1/$d/$n.service; [ -e "$f" ] && { echo "$f"; return; }; done
        f=/usr/share/dbus-1/system.d/$n.conf; [ -e "$f" ] && { echo "$f"; return; }
        case $n in *.*) n=${n%.*} ;; *) n= ;; esac
    done
    echo "?"
}

# The PKGBUILDs' arrays, read by bash as makepkg does (in a subshell; nothing runs but the
# top level, which only assigns variables and defines functions).
# A virtual name (sh) is listed as itself and as the installed package that provides it.
pkgarr() {
    # shellcheck disable=SC1090  # the PKGBUILD named by the caller
    ( source "$1" >/dev/null 2>&1; eval "printf '%s\n' \"\${$2[@]}\"" ) | sed -E 's/[:<>=].*$//' | grep -v '^$' |
        while read -r p; do echo "$p"; LC_ALL=C pacman -Qi "$p" 2>/dev/null | sed -n 's/^Name *: //p'; done | sort -u
}
S_DEP=$(pkgarr dist/arch/PKGBUILD depends); S_OPT=$(pkgarr dist/arch/PKGBUILD optdepends); S_MAKE=$(pkgarr dist/arch/PKGBUILD makedepends)
M_DEP=""; M_OPT=""
if [ -n "$DOTFILES" ]; then M_DEP=$(pkgarr "$DOTFILES/packages/PKGBUILD" depends); M_OPT=$(pkgarr "$DOTFILES/packages/PKGBUILD" optdepends); fi
[ -n "$S_DEP" ] || { echo "deps: can't read dist/arch/PKGBUILD's depends" >&2; exit 2; }
inlist() { grep -qxF "$1" <<<"$2"; }

where() {   # package → where it is listed now
    local p=$1
    if [ "$p" = shellf ]; then echo "shellf itself"
    elif inlist "$p" "$S_DEP"; then echo "shellf depends"
    elif inlist "$p" "$S_OPT"; then echo "shellf optdepends"
    elif inlist "$p" "$S_MAKE"; then echo "shellf makedepends"
    elif inlist "$p" "$M_DEP"; then echo "shellf-session depends"
    elif inlist "$p" "$M_OPT"; then echo "shellf-session optdepends"
    elif [ -n "${BASE[$p]:-}" ]; then echo "base (allowlist)"
    else echo ""; fi
}

T=$(mktemp -d "${TMPDIR:-/tmp}/shellf-deps.XXXXXX") || exit 2
trap 'rm -rf "$T"' EXIT

resolve() {   # items on stdin → kind<TAB>name<TAB>package
    local kind name path pkg
    while IFS=$'\t' read -r kind name path; do
        case $path in dbus:*) path=$(dbus_file "${path#dbus:}") ;; esac
        case $path in
            pkg:*) pkg=${path#pkg:} ;;
            \?) pkg="?" ;;
            *) pkg=$(LC_ALL=C pacman -Qqo "$path" 2>/dev/null | head -1); [ -n "$pkg" ] || pkg="?" ;;
        esac
        printf '%s\t%s\t%s\n' "$kind" "$name" "$pkg"
    done
}

mapfile -t SHIPPED < <(shipped_files)
items_for "${SHIPPED[@]}" > "$T/items"
for r in "${RUNTIME[@]}"; do
    IFS='|' read -r file src needle <<<"$r"
    if grep -qF -- "$needle" "$src" 2>/dev/null; then printf 'file\t%s (%s)\t%s\n' "$file" "$src" "$file" >> "$T/items"
    else printf 'file\t%s: %s no longer has %s (update RUNTIME)\t?\n' "$file" "$src" "$needle" >> "$T/items"; fi
done
# Fonts named in presentation/ui/tokens.json (type.family): vendored in presentation/ui/fonts/
# (nothing to install), else the installed file that provides the family, by exact name (fc-list), then its package.
tj=presentation/ui/tokens.json
sk=$(dirname "$tj")
vend=$( [ -d "$sk/fonts" ] && find "$sk/fonts" -type f \( -name '*.ttf' -o -name '*.otf' \) -exec fc-scan --format '%{family}\n' {} \; 2>/dev/null | tr ',' '\n')
node -e 'const t=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")); for (const f of Object.values((t.type||{}).family||{})) console.log(f)' "$tj" 2>/dev/null | sort -u |
while read -r fam; do
    if grep -qxF "$fam" <<<"$vend"; then continue; fi
    file=$(fc-list --format '%{file}\n' ":family=$fam" 2>/dev/null | sort | head -1)
    printf 'font\t%s (%s)\t%s\n' "$fam" "$tj" "${file:-?}"
done >> "$T/items"
resolve < "$T/items" | sort -u > "$T/used"

fail=0
: > "$T/table"
while IFS=$'\t' read -r kind name pkg; do
    w=$( [ "$pkg" = "?" ] || where "$pkg")
    if [ "$pkg" = "?" ]; then note="UNRESOLVED: install it, or add it to NOT_HERE/RUNTIME"; fail=1
    elif [ -z "$w" ] && [ -z "$DOTFILES" ]; then note="NOT CHECKED: not in shellf's lists; set SHELLF_DOTFILES to check the session's"
    elif [ -z "$w" ]; then note="MISSING: add to shellf depends (can't run without it) or optdepends (degrades), or shellf-session"; fail=1
    else note=$w; fi
    printf '%-8s %-58s %-24s %s\n' "$kind" "$name" "$pkg" "$note" >> "$T/table"
done < "$T/used"

# Stale: a shellf depends/optdepends entry that nothing above resolves to. A virtual name
# (sh) counts as the package that provides it.
used_pkgs=$(cut -f3 "$T/used" | sort -u)
for p in $S_DEP $S_OPT; do
    real=$(LC_ALL=C pacman -Qi "$p" 2>/dev/null | sed -n 's/^Name *: //p')
    inlist "$p" "$used_pkgs" || inlist "${real:-$p}" "$used_pkgs" || {
        printf '%-8s %-58s %-24s %s\n' "stale" "(listed in shellf $(inlist "$p" "$S_DEP" && echo depends || echo optdepends))" "$p" "STALE: nothing shellf ships uses it; remove it or move it to shellf-session" >> "$T/table"
        fail=1; }
done

if [ $fail = 1 ] || [ $verbose = 1 ]; then
    printf '%-8s %-58s %-24s %s\n' kind "program / module / service / file" package "where" ; cat "$T/table"
fi

if [ $tests = 1 ]; then
    mapfile -t TF < <(test_files)
    items_for "${TF[@]}" | resolve | sort -u > "$T/testused"
    extra=$(cut -f3 "$T/testused" | sort -u | comm -23 - <(printf '%s\n' "$used_pkgs"))
    echo "test-only code (tests/skins, FixtureAdapter) uses packages the shipped code doesn't: ${extra:-none}"
fi

n=$(wc -l < "$T/used")
if [ $fail = 0 ]; then echo "deps: $n programs, modules, services and files, each in a package list$([ -n "$DOTFILES" ] || echo "; session-only ones not checked, set SHELLF_DOTFILES") (pass)"
else echo "deps: FAIL (see the table)"; fi
exit $fail
