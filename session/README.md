# session/

The desktop around shellf, as `install.sh` sets it up (docs/install.md).

- `config/<program>/`: one stow package per program, mirroring paths from `$HOME`
  (`config/kitty/.config/kitty/kitty.conf` → `~/.config/kitty/kitty.conf`), including
  `config/environment/` (`~/.config/environment.d/10-shellf.conf` for `~/.local/bin` on
  `PATH` and `QT_QPA_PLATFORMTHEME=qt6ct`), `config/lxqt-policykit/`, `config/qt6ct/` (palette + QSS),
  `config/swaylock/`, `config/rofi/`, `config/cliphist/`, `config/waybar/`, and `config/xdg-desktop-portal/`. Light/dark variants for
  `qt6ct`, `swaylock`, `rofi`, and `waybar` are generated from `skins/brut/tokens.json` via `scripts/gen-themes.mjs`
  (and regenerated at runtime on startup/reload/resync via `ThemeModel.qml` + `model/externalThemes.mjs`).
- `system.md`: system-level setup (system services), with the apply and undo commands that
  `install.sh` reads from its `system-items` block.
- `user-units.txt`: packaged user units the session enables (`shellf.service`). Units under
  `config/*/.config/systemd/user/` with `[Install]` (`awww`, `swayidle`, `lxqt-policykit`, `cliphist`) are enabled too
  (notifications render natively in `shellf`, with `mako` installed as a D-Bus-activated fallback only;
  `waybar.service` has no `[Install]` section and only starts on `shellf.service` `OnFailure=`).
  (notifications render natively in `shellf`, with `mako` installed as a D-Bus-activated fallback only).
- The package list is `dist/arch/session/PKGBUILD` (`aur.txt`, `unsorted.txt` beside it).

## Add a package
- Official repositories: add it to `depends=` in `dist/arch/session/PKGBUILD`, under the
  group it belongs to. Not if shellf's own `depends=` already has it.
- AUR only: add `name: reason` to `optdepends=` and a line to `aur.txt` (name, what it's for,
  the official package that would replace it, if one exists). Never in `depends=`.
- Not sure it belongs: `unsorted.txt` with a one-line reason.
- Leave out the base system, personal applications and build tools.

## Add a config
1. Copy it to `config/<program>/<path from $HOME>`. Leave out backups, caches, state and
   machine-generated files.
2. Check it for secrets (tokens, keys, passwords, long base64 strings). A file that mixes
   settings and a secret stays out.
3. A font the config names must come from a package (in shellf-session's `depends=`) or be
   vendored in the repository with its licence; nothing from `~/.local/share/fonts`.
4. Mark machine-specific lines (monitor names and modes, backlight and input devices) with a
   `MACHINE-SPECIFIC` comment.
5. A new user unit goes under `config/<program>/.config/systemd/user/`. A packaged unit the
   session needs goes in `user-units.txt`.
6. `./install.sh` (dry run) lists the new link; `tests/scripts/install-sandbox.sh` checks
   install and removal in a throwaway HOME.

## Add a system-level step
Add a line to the `system-items` block in `system.md`: `id | check | apply | undo | why`.
`check` must succeed exactly when the step is already done (it runs without root). Explain
anything non-obvious under the block.
