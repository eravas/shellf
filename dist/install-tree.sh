#!/bin/sh
# Lays out an installed shellf under <destdir> (the package's $pkgdir; any directory in tests):
#   dist/install-tree.sh <source tree> <destdir>
#   /usr/share/shellf/           the QML tree (shell.qml, config, contract, model, presentation,
#                                skins) and scripts/lock-cmd; nothing from tests/ or docs/
#   /usr/bin/shellf              the wrapper (dist/shellf)
#   /usr/lib/systemd/user/shellf.service
#   /usr/share/doc/shellf/       README.md, config.md, config.example.json, architecture.md
#   /usr/share/licenses/shellf/  LICENSE (LGPL-3.0), LICENSE-GPL (the GPL text it builds on),
#                                OFL-GermaniaOne.txt (brut's vendored display font, also kept
#                                beside the font in skins/brut/fonts/)
# Writes nothing outside <destdir>. The one place that decides the layout: the PKGBUILD runs it,
# and tests/scripts/package.sh checks its result.
set -eu
SRC=$1; DEST=$2
[ -f "$SRC/shell.qml" ] || { echo "install-tree: $SRC has no shell.qml" >&2; exit 2; }
share=$DEST/usr/share/shellf
for f in "$SRC"/*.qml; do
    install -Dm644 "$f" "$share/$(basename "$f")"
done
for dir in config contract model presentation skins; do
    (cd "$SRC" && find "$dir" -type f \( -name '*.qml' -o -name '*.mjs' -o -name '*.json' -o -name '*.sh' -o -name '*.png' -o -name 'qmldir' -o -name '*.ttf' -o -name 'OFL.txt' \)) |
    while IFS= read -r f; do
        case "$f" in *.sh) mode=755 ;; *) mode=644 ;; esac
        install -Dm$mode "$SRC/$f" "$share/$f"
    done
done
install -Dm755 "$SRC/scripts/lock-cmd" "$share/scripts/lock-cmd"
install -Dm755 "$SRC/dist/shellf" "$DEST/usr/bin/shellf"
install -Dm644 "$SRC/dist/arch/shellf.service" "$DEST/usr/lib/systemd/user/shellf.service"
for f in README.md docs/config.md dist/config.example.json docs/architecture.md; do
    install -Dm644 "$SRC/$f" "$DEST/usr/share/doc/shellf/$(basename "$f")"
done
for f in LICENSE LICENSE-GPL; do
    install -Dm644 "$SRC/$f" "$DEST/usr/share/licenses/shellf/$f"
done
install -Dm644 "$SRC/skins/brut/fonts/OFL.txt" "$DEST/usr/share/licenses/shellf/OFL-GermaniaOne.txt"
