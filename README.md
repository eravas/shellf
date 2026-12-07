# shellf

A desktop shell for Wayland, built on [Quickshell](https://quickshell.org) (QML), paired with a
MangoWC-first desktop session (with Hyprland support). One configurable bar on any screen
edge (`left`, `right`, `top`, `bottom`), composable `bar.tiles` with collapsible `decor`
buffers, quick controls (clock/calendar, battery/profiles, network,
Bluetooth, volume, microphone, brightness, workspaces/tags, tray, wallpaper switcher, light/dark
theme toggle), and a keybind cheat sheet.

Peripheral subsystems on the MangoWC session are externalized into focused standard tools
synced to `shellf`'s active token palette:

- **Greeter:** `greetd` + `cage` running `shellf`'s standalone [`greeter.qml`](greeter.qml)
  styled from [`presentation/ui/tokens.json`](presentation/ui/tokens.json) (with [`GreeterFallback.qml`](presentation/GreeterFallback.qml); see [`session/system.md`](session/system.md)).
- **Lock screen:** `swaylock` (via `swayidle` + `~/.config/swaylock/lock.sh`), inheriting a
  pre-cached slightly blurred copy of the active `awww` wallpaper (`ffmpeg`), falling back to
  the active `lockGround` color.
- **Notifications:** built-in `shellf` notification server and bar module (`SUPER+N`), with `mako`
  installed only as a D-Bus-activated fallback if `shellf` is stopped (0 MB resident while `shellf` runs).
- **Polkit agent:** `lxqt-policykit` (Qt6, styled via `qt6ct`).
- **Removable storage & files:** `pcmanfm-qt` (`SUPER+E`, Qt6 via `qt6ct`) + `gvfs` / `udisks2`
  / `udisksctl` (`storage.enabled: false` and `notifications.enabled: true` in
  `session/config/shellf/.config/shellf/config.json`; in-shell storage remains available
  for standalone configs).
- **External unified launcher & clipboard:** `rofi` (`SUPER+SPACE` combi apps + files,
  `SUPER+R` apps), synced to the active light/dark token palette, plus `cliphist` +
  `wl-clipboard` (`SUPER+SHIFT+V`).
- **Taskbar:** compact window strip (`windows` tile) inside `shellf` via `wlr-foreign-toplevel-management`
  supporting both vertical and horizontal bars (left-click activate, middle-click close, right-click panel).
- **Crash-fallback bar:** `waybar` wired via `OnFailure=waybar.service` and `Conflicts=` on
  `shellf.service` (not enabled at login; stops automatically when `shellf` recovers).

Errors and missing services show as explicit states on the bar, never as blanks. Nothing animates
at rest. Design notes live in `docs/` (`requirements`, `architecture`, `validation`, `install`).

## Requirements

- **Arch Linux** (the packaged desktop below; other distributions can run from a checkout, see
  "Development").
- `quickshell` 0.3.x, Qt 6 (`qt6-declarative`), `systemd` (user units), `dbus`, `pam`, `ttf-ibm-plex`.
- A compositor that starts `graphical-session.target` and imports `WAYLAND_DISPLAY` into the
  systemd user manager (MangoWC and Hyprland both do; `mango-session.target` / `start-hyprland`).
- **Full desktop (`shellf-session`):** `mangowm` (repository or `mangowm-git` AUR), `hyprland`,
  `xdg-desktop-portal-hyprland`, `xdg-desktop-portal-lxqt`, `xdg-desktop-portal-wlr`,
  `awww`, `ffmpeg`, `swayidle`, `swaylock`, `mako` (D-Bus fallback), `lxqt-policykit`,
  `pcmanfm-qt`, `qt6ct`, `gvfs`, `udisks2`, `glib2`, `wlopm`, `brightnessctl`, `pipewire` +
  `wireplumber` + `pavucontrol-qt` + `playerctl`, `networkmanager`, `bluez` + `bluez-utils`,
  `upower`, `power-profiles-daemon`, `polkit`, `xdg-utils`, `kitty`, `rofi`, `cliphist`,
  `wl-clipboard`, `waybar` (crash failover only), `grim`, `slurp`, `flameshot`, `greetd`, `cage`, `stow`,
  `adwaita-icon-theme`, `ttf-jetbrains-mono`, `noto-fonts`.
- See [`dist/arch/PKGBUILD`](dist/arch/PKGBUILD), [`dist/arch/session/PKGBUILD`](dist/arch/session/PKGBUILD),
  and [`docs/install.md`](docs/install.md) for the exact dependency breakdown.

## Install

### Full desktop (recommended)

`./install.sh` installs or links the full desktop—Arch packages, `shellf` and `shellf-session`
meta-package built from committed `HEAD`, stowed configs under `session/config/` into `$HOME`,
optional root system setup in [`session/system.md`](session/system.md), and systemd user
units (`swayidle`, `shellf`, `lxqt-policykit`, `awww`, `cliphist`; automatically disabling
conflicting `hyprpolkitagent.service`):

```sh
git clone https://github.com/eravas/shellf.git && cd shellf
./install.sh                   # dry run: inspect every package, link, system command, and unit
./install.sh --apply           # apply (prompts before each root command; prints yay cmd for AUR)
./install.sh --apply --with-aur   # also installs AUR entries from dist/arch/session/aur.txt
```

To use the live worktree workflow on an already-set-up development machine (links `session/config/*`
plus a `~/.local/bin/shellf` shim pointing at `~/.local/share/shellf-live`, skipping packages
and system steps):

```sh
./install.sh --dev --apply
```

### shellf package alone

To install only `shellf` (no `$HOME` configs or `shellf-session` tools):

```sh
git clone https://github.com/eravas/shellf.git && cd shellf
scripts/build-package                    # as your user: makepkg on the committed HEAD
sudo pacman -U shellf-*.pkg.tar.zst
systemctl --user enable --now shellf.service
```

What it installs: the QML tree in `/usr/share/shellf/`, `/usr/bin/shellf`, the user unit
`/usr/lib/systemd/user/shellf.service` (guarded by `ConditionEnvironment=WAYLAND_DISPLAY`), and
docs in `/usr/share/doc/shellf/`. Full compositor/idle examples live in
[`session/config/mango/.config/mango/config.conf`](session/config/mango/.config/mango/config.conf),
[`session/config/hypr/.config/hypr/hyprland.lua`](session/config/hypr/.config/hypr/hyprland.lua),
and [`session/config/swayidle/.config/swayidle/config`](session/config/swayidle/.config/swayidle/config).

## Usage

### Session keybinds (MangoWC defaults)

| Keybind | Action |
|---|---|
| `SUPER + Q` | Terminal (`kitty`) |
| `SUPER + E` | File manager & removable drives (`pcmanfm-qt`) |
| `SUPER + SPACE` | `rofi` unified launcher (`rofi -show combi`: apps + files) |
| `SUPER + R` | `rofi` app launcher (`rofi -show drun`) |
| `SUPER + SHIFT + V` | Clipboard history (`cliphist list \| rofi -dmenu \| cliphist decode \| wl-copy`) |
| `SUPER + N` | Toggle `shellf` notification popover (`shellf ipc call shellf popover notifications ''`) |
| `SUPER + L` | Lock session (`loginctl lock-session` → `~/.config/swaylock/lock.sh`) |
| `SUPER + /` | Toggle `shellf` keybind cheat sheet |
| `SUPER + SHIFT + Q` | `shellf` power menu (fallback to `rofi` power-menu script) |
| `SUPER + SHIFT + R / F` | Region screenshot (`flameshot gui`) / Full-screen screenshot |
| `SUPER + C / V / M` | Close window / Toggle floating / Exit MangoWC |
| `SUPER + Arrows` / `1–9` | Focus direction / Switch tags (`SUPER+SHIFT+1–9` move window) |
| `SUPER + J / Tab / CTRL+R` | Switch layout / Overview / Reload MangoWC config |
| Hardware keys | Volume, mic mute, brightness (via `shellf` with direct `wpctl`/`brightnessctl` fallback), media (`playerctl`) |

On Hyprland (`hyprland.lua`), `SUPER + N` likewise opens `shellf`'s built-in notification popover,
and `lock_cmd` invokes `shellf lock` with `~/.config/swaylock/lock.sh` fallback.

### Theming, Wallpapers & IPC

- **Light / dark toggle:** Click the theme button in the bar (or run
  `shellf ipc call shellf theme toggle`). This switches `shellf` live, updates `gsettings`
  freedesktop `color-scheme`, and updates the active scheme configs for `swaylock`, `rofi`,
  `waybar`, and `qt6ct` (already-open Qt6 apps like `pcmanfm-qt` pick up palette changes when reopened).
- **Customizing tokens:** Edit [`presentation/ui/tokens.json`](presentation/ui/tokens.json)
  (or point `$SHELLF_TOKENS_PATH` at an external file; [`presentation/ui/tokens.mjs`](presentation/ui/tokens.mjs)
  keeps a built-in `DEFAULT_TOKENS` fallback). On startup, restart, `config.json` reload,
  or `shellf ipc call shellf theme sync`, `shellf` regenerates changed external theme files
  under `$XDG_CONFIG_HOME` without touching git-tracked stow targets (for repository checks/commits,
  run `node scripts/gen-themes.mjs`).
- **Wallpapers:** Drop images into `~/.config/shellf/wallpapers` and switch from the bar's
  wallpaper module (`awww`). When an image is active and `ffmpeg` is installed, `shellf`
  pre-caches a slightly blurred copy at `~/.cache/shellf/lock-wallpaper.png` so `swaylock`
  displays it immediately on lock or suspend without encoding delay.
- **Useful IPC:** `shellf ipc call shellf dump`, `cheatsheet`, `powerMenu`,
  `bar toggle`, `theme toggle|light|dark|sync`, `lock`, `quit`.

## Configuration

Configuration has two parts:

1. **Behaviour, edge & tiles (`~/.config/shellf/config.json`):** JSON plus `//` comments,
   every key optional, reloaded live on change. Set `bar.edge` (`"left"`, `"right"`, `"top"`,
   or `"bottom"`), `bar.thickness` (`0` uses token defaults: `96`/`56` vertical, `44`/`34`
   horizontal), and `bar.tiles` (ordered tile strings or `{ type, fill, pattern, patternColor, text, weight, minLength, items }` objects, including duplicates and collapsible `decor` tiles).
   Invalid values fall back per key to their defaults and are reported in the bar's `config` tile.
2. **Visual styling & patterns (`presentation/ui/tokens.json`):** Semantic light/dark color roles,
   spacing, dynamic `Canvas` fill patterns (`SurfaceFill`), and `decor` defaults.

- Step-by-step setup & copy-paste examples (vertical right-edge, horizontal top-bar, and custom `tokens.json` patterns): [`docs/config.md`](docs/config.md#step-by-step-setup--examples).
- Every key with its default and meaning: [`docs/config.md`](docs/config.md).
- A commented example: [`dist/config.example.json`](dist/config.example.json)
  (installed as `/usr/share/doc/shellf/config.example.json`).
- Session default: [`session/config/shellf/.config/shellf/config.json`](session/config/shellf/.config/shellf/config.json)
  sets `"notifications": { "enabled": true, "external": "none" }` and `"storage": { "enabled": false }` for `pcmanfm-qt`.

## Uninstall

For the full `./install.sh` setup (`--remove` dry-runs without `--apply`):

```sh
./install.sh --remove --apply
```

It disables the session units, re-enables any conflicting unit it disabled, unlinks stowed
configs and removes runtime-synced theme files, restores backed-up originals, undoes recorded
system changes (after prompt), and removes `shellf-session` + `shellf` (`~/.config/shellf/wallpapers`
is kept if it contains files, and `~/.local/state/shellf` stays untouched). For standalone
package installs:

```sh
systemctl --user disable --now shellf.service
sudo pacman -R shellf
```

## Recovery

- **The bar is gone or broken.** `systemctl --user status shellf`, `journalctl --user -u shellf
  -b`. After 5 crashes in 60 s the unit stays failed: `systemctl --user reset-failed shellf &&
  systemctl --user start shellf`. A bad config never stops it starting (defaults are used).
- **Locked out at the lock screen.** From a TTY (`Ctrl+Alt+F3`), log in and recover `swaylock`
  or `shellf`: `XDG_RUNTIME_DIR=/run/user/$(id -u) WAYLAND_DISPLAY=wayland-1 swaylock --daemonize`
  (check socket name with `ls /run/user/$(id -u)/wayland-*`), or restart `shellf`:
  `systemctl --user restart shellf`. Last resort: `loginctl terminate-session <id>`.
- **Too many wrong passwords.** `pam_faillock` locks the account (by default 10 minutes after 3
  failures in 15); wait or reset as root: `faillock --user <you> --reset`.
- **A stale lock marker** (in-shell lock triggers right after login): `rm /run/user/$(id -u)/shellf/locked`.
- **Notifications stopped.** Check `busctl --user status org.freedesktop.Notifications` (if
  another daemon owns the bus name, `shellf` stays in standby; `mako` activates on demand via
  D-Bus only when `shellf` is not running).

## Dogfooding (developing it while using it)

The author runs shellf from a git worktree, not from the checkout being edited, because
Quickshell reloads on every file change:

- `~/src/shellf`: the working checkout; feature/stage branches merged to `main` after review.
- `~/.local/share/shellf-live`: a worktree on branch `live`, run by the user unit in
  `dist/shellf.service` (installed in `~/.config/systemd/user/`, which takes precedence over a
  packaged unit of the same name).
- `scripts/promote` tests `main`'s committed tree (`tests/static.sh`, `tests/headless/run.sh`)
  in a throwaway worktree, then fast-forwards `live` and restarts the unit;
  `scripts/rollback` steps back one promotion. Both refuse while the session is locked.
- `scripts/check-live`: a read-only health check of the running shell.
- `install.sh --dev --apply`: links the session configs plus `~/.local/bin/shellf` pointing at
  the live worktree.

Full description: [`docs/validation.md`](docs/validation.md) ("Dogfooding").

## Development

- Run a copy: `qs -p .` (or `SHELLF_ROOT=$PWD shellf`). Talk to it by PID:
  `qs ipc --pid <pid> call shellf dump`.
- Layers: model (services, state machines, pure ES renderers) → contract (per component: level,
  state, label, detail, actions) → presentation ([`presentation/`](presentation/) hosts + built-in [`presentation/ui/`](presentation/ui/) views). See [`docs/architecture.md`](docs/architecture.md).
- Tests: `tests/static.sh` (unit tests, layer/rest/token lints, script sandboxes, generated config
  and external theme `--check`, package & `deps.sh` checks, `shellcheck`) and
  `tests/headless/run.sh` (headless Sway on a private D-Bus bus, fake services; never touches the running session).
- Generators: `node scripts/gen-config.mjs`, `node scripts/gen-shadow.mjs`,
  `node scripts/gen-themes.mjs`.

## Compositors

- **MangoWC** (primary session target): workspaces through `ext-workspace`, externalized
  `swaylock` / `lxqt-policykit` / `pcmanfm-qt` / `xdg-desktop-portal-lxqt` (`session/config/mango/`).
- **Hyprland** (0.57, Lua config): workspaces through Hyprland IPC, in-shell or externalized
  subsystems (`session/config/hypr/`).
- Headless **Sway** runs the automatic tests.

## Licence

GNU LGPL 3.0 only, as Quickshell: [`LICENSE`](LICENSE), with the GNU GPL 3.0 text it builds on
in [`LICENSE-GPL`](LICENSE-GPL) (and [`presentation/ui/fonts/OFL.txt`](presentation/ui/fonts/OFL.txt) for vendored Germania One).
