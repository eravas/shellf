# shellf

A desktop shell for Wayland, built on [Quickshell](https://quickshell.org) (QML/JS), for a
MangoWC-first desktop with Hyprland support. shellf is the bar and what opens from it:
one configurable bar on any screen edge, composable `bar.tiles`, quick controls (clock and
calendar, battery and power profiles, network, Bluetooth, volume, microphone, brightness,
workspaces/tags, a window strip, tray, storage, notifications, wallpaper switcher, light/dark
toggle, power), notification popups, a keybind cheat sheet (`SUPER + /`), the Codex
(`SUPER + ,`), and a lock screen that fails locked.

The rest of the desktop is standard tools, configured and installed by the
[dotfiles](https://github.com/eravas/dotfiles) repo (which carries shellf as a submodule):
rofi (launcher), swayidle + swaylock (idle, fallback locker), lxqt-policykit (polkit),
pcmanfm-qt + udisksctl (files, drives), cliphist, mako (notification fallback) and waybar
(crash-fallback bar). If shellf fails, the session still locks, authenticates, launches and
shows a bar. shellf keeps those tools on its palette by generating their colour files.

Errors and missing services show as explicit states on the bar, never as blanks. Nothing
animates at rest.

## Install
The whole desktop: see the dotfiles README (`./install.sh` dry run, `--apply`,
`--dev` for a development machine). shellf alone, as an Arch package:

```sh
git clone https://github.com/eravas/shellf.git && cd shellf
scripts/build-package                     # makepkg on the committed HEAD
sudo pacman -U shellf-*.pkg.tar.zst
systemctl --user enable --now shellf.service
```

What it installs, what a session must provide, and the dependency policy:
[docs/install.md](docs/install.md).

## Use
- **IPC:** `shellf ipc call shellf <fn>`: `dump`, `popover <name> ''`, `powerMenu`,
  `cheatsheet`, `codex [chapter]`, `invokeFlash`, `invokeFlashAt "<x y w h radius surface-w surface-h>"`, `key volume|microphone|brightness <role or action>`, `bar compact|expand|toggle|focus`,
  `theme toggle|light|dark|sync`, `lock`, `quit`.
- **Theme:** the theme tile or `theme toggle` switches shellf live, sets `gsettings`
  `color-scheme`, and switches the generated qt6ct, swaylock, rofi, waybar, mango and hypr
  colour files.
- **Wallpapers:** images in `~/.config/shellf/wallpapers`, switched from the wallpaper tile
  (awww). With ffmpeg, a blurred copy is cached for swaylock.
- `shellf tokens` prints the tokens.json in use, for programs that follow the palette.
- Keybinds live in dotfiles (`keybinds.toml` → both compositors); the cheat sheet reads the
  live compositor config.

## Configuration
- **Behaviour** (`~/.config/shellf/config.json`, JSON with `//` comments, every key
  optional, reloaded live): `bar.edge` (`left`, `right`, `top`, `bottom`), `bar.thickness`
  (`0` = token default), `bar.tiles`, and the rest in [docs/config.md](docs/config.md)
  (generated; example in [dist/config.example.json](dist/config.example.json)).
- **Look** (`presentation/ui/tokens.json`, or `$SHELLF_TOKENS_PATH`): the Grimoire palette
  (19 colour roles per scheme plus an opacity scale), type, spacing, motion, patterns,
  glyphs and icons. Built-in fallback in `presentation/ui/tokens.mjs`.

## Recovery
- **Bar gone:** `systemctl --user status shellf`, `journalctl --user -u shellf -b`. waybar
  takes over while shellf is failed. After 5 crashes in 60 s:
  `systemctl --user reset-failed shellf && systemctl --user start shellf`. A bad config never
  stops it starting (defaults are used).
- **Stuck at the lock screen:** from a TTY (`Ctrl+Alt+F3`):
  `XDG_RUNTIME_DIR=/run/user/$(id -u) WAYLAND_DISPLAY=wayland-1 swaylock --daemonize`
  (check the socket name with `ls /run/user/$(id -u)/wayland-*`), or
  `systemctl --user restart shellf`. Last resort: `loginctl terminate-session <id>`.
- **Too many wrong passwords:** `pam_faillock` (by default 10 minutes after 3 failures in
  15); wait, or as root `faillock --user <you> --reset`.
- **Stale lock marker** (locks right after login): `rm /run/user/$(id -u)/shellf/locked`.
- **Notifications stopped:** `busctl --user status org.freedesktop.Notifications`. If
  another daemon owns the name, shellf stays in standby and says who.

## Development
- Run a copy: `qs -p .` (or `SHELLF_ROOT=$PWD shellf`); talk to it by PID:
  `qs ipc --pid <pid> call shellf dump`.
- Layers: model → contract (per component: level, state, label, detail, actions) →
  presentation (hosts + `presentation/ui/`). [docs/architecture.md](docs/architecture.md).
- Tests: `tests/static.sh` and `tests/headless/run.sh` (headless Sway, private bus, fake
  services). Set `SHELLF_DOTFILES` (or work inside dotfiles) for the checks against the
  session's files. [docs/validation.md](docs/validation.md).
- Generators: `node scripts/gen-config.mjs`, `node scripts/gen-shadow.mjs`,
  `node scripts/gen-themes.mjs [STOW_DIR]` (dotfiles' `sync-themes.sh` runs it).
- Dogfooding: the daily shell runs from a `live` worktree that only `scripts/promote` and
  `scripts/rollback` move (docs/validation.md, "Dogfooding").

## Compositors
- **MangoWC** (primary): workspaces through `ext-workspace`.
- **Hyprland** (Lua config): workspaces through Hyprland IPC.
- **dwl-class / none:** `compositor: "none"`, everything but workspaces.
- Headless **Sway** runs the automatic tests.

## Licence
GNU LGPL 3.0 only, as Quickshell: [LICENSE](LICENSE), with the GNU GPL 3.0 text it builds on
in [LICENSE-GPL](LICENSE-GPL). Germania One is vendored under its OFL
([presentation/ui/fonts/OFL.txt](presentation/ui/fonts/OFL.txt)).
