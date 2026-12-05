# shellf

A desktop shell for Wayland, built on [Quickshell](https://quickshell.org) (QML). One bar on
the left or right screen edge, a keyboard launcher, notifications, removable storage, a lock
screen, and the usual status items (clock, battery, network, Bluetooth, volume, brightness,
workspaces, tray). Hyprland is the primary compositor; MangoWC is meant to work too (see
"Compositors").

It wraps the standard services instead of reimplementing them: NetworkManager, PipeWire,
UPower, logind, UDisks2, BlueZ, PAM, polkit and the compositor's IPC. Errors and missing
services show as explicit states on the bar, never as blanks. Nothing animates at rest.

Status: personal software, used daily by its author on one Arch Linux laptop. The design
notes are in `docs/` (requirements, architecture, validation).

## Requirements

- Arch Linux (the package below; other distributions: run it from a checkout, see
  "Development").
- `quickshell` 0.3.x (in Arch's extra repository), Qt 6, systemd (user units), D-Bus, PAM.
- A compositor that starts `graphical-session.target` and imports `WAYLAND_DISPLAY` into the
  systemd user manager (Hyprland's `start-hyprland` does).
- Optional, each for one feature: hyprland (hyprctl), pipewire + wireplumber (volume),
  brightnessctl, awww (wallpaper switcher), NetworkManager, bluez + bluez-utils, upower,
  power-profiles-daemon, udisks2 + glib2 (removable storage, gsettings dark/light sync),
  polkit, swaylock (the lock fallback: keep it installed), xdg-utils, kitty (terminal),
  fuzzel (external launcher), pavucontrol, blueman, adwaita-icon-theme (icons). The PKGBUILD
  lists them with reasons; a missing one turns its feature off and says so.
- Around it: an idle daemon to call the lock (swayidle or hypridle) and a polkit agent
  (hyprpolkitagent). `docs/install.md` lists what a session must provide.

## Install

The whole desktop (shellf, the packages around it, configs, services) is one script:
`./install.sh` (a dry run; `--apply` to act, `--remove` to take it back out). See
[`docs/install.md`](docs/install.md). shellf alone:

```sh
git clone https://github.com/eravas/shellf.git && cd shellf
scripts/build-package                    # as your user: makepkg on the committed HEAD
sudo pacman -U shellf-*.pkg.tar.zst
systemctl --user enable --now shellf.service
```

What it installs (and nothing else): the QML tree in `/usr/share/shellf/`, `/usr/bin/shellf`,
the user unit `/usr/lib/systemd/user/shellf.service`, and docs in `/usr/share/doc/shellf/`. It
never writes to your home directory.

Then, in your compositor's config (Hyprland Lua shown; MangoWC: see its checklist in
`docs/validation.md`):

```lua
-- The launcher; fuzzel if shellf doesn't answer within a second.
hl.bind(mainMod .. " + SPACE", hl.dsp.exec_cmd("timeout 1 shellf ipc call shellf launcher || fuzzel"))
-- The notification history.
hl.bind(mainMod .. " + N", hl.dsp.exec_cmd("shellf ipc call shellf popover notifications ''"))
-- The keybind cheat sheet.
hl.bind(mainMod .. " + SLASH", hl.dsp.exec_cmd("shellf ipc call shellf cheatsheet"))
-- Lock through logind, so this, idle and lid close all use the idle daemon's lock command.
hl.bind(mainMod .. " + L", hl.dsp.exec_cmd("loginctl lock-session"))
-- If the lock client dies, a new one (shellf restarted, or swaylock) may take the lock over.
-- misc = { allow_session_lock_restore = true }
```

And in the idle daemon, to lock with shellf (swaylock if shellf can't). swayidle
(`~/.config/swayidle/config`, run as `swayidle -w`; the full file is in
`session/config/swayidle/`):

```
lock 'shellf lock || pidof swaylock || swaylock --daemonize'
before-sleep 'shellf lock || pidof swaylock || swaylock --daemonize'
```

hypridle instead: `lock_cmd =` the same command, `before_sleep_cmd = loginctl lock-session`.

Notifications: shellf owns `org.freedesktop.Notifications`. Stop any other notification
daemon (mako, dunst) first, or shellf waits in standby until it exits.

## Configuration

`~/.config/shellf/config.json`: JSON plus `//` comments, every key optional, reloaded on
change. Invalid values fall back to their defaults and are reported in the bar's config item.

- Every key with its default and meaning: [`docs/config.md`](docs/config.md).
- A commented example to copy from: [`dist/config.example.json`](dist/config.example.json)
  (installed as `/usr/share/doc/shellf/config.example.json`).

## Uninstall

```sh
systemctl --user disable --now shellf.service    # each user who enabled it
sudo pacman -R shellf
```

Your config and state stay: `~/.config/shellf/`, `~/.local/state/shellf/`. To remove them too:
`rm -rf ~/.config/shellf ~/.local/state/shellf`. If your idle daemon's lock command points at
shellf, point it back at swaylock, and restore your launcher binds. (`./install.sh --remove`
puts back the configs it replaced, for the one-script install.)

## Recovery

- **The bar is gone or broken.** `systemctl --user status shellf`, `journalctl --user -u shellf
  -b`. After 5 crashes in 60 s the unit stays failed: `systemctl --user reset-failed shellf &&
  systemctl --user start shellf`. A bad config never stops it starting (defaults are used).
- **Locked out at the lock screen.** shellf fails locked: a crash or restart leaves the session
  locked, never open. From a TTY (Ctrl+Alt+F3), log in, then either take the lock over with
  swaylock:
  `XDG_RUNTIME_DIR=/run/user/$(id -u) WAYLAND_DISPLAY=wayland-1 swaylock &` (the socket name:
  `ls /run/user/$(id -u)/wayland-*`), switch back and unlock there; or
  `systemctl --user restart shellf` (it locks again and takes your password). Hyprland needs
  `misc:allow_session_lock_restore = true` for either. Last resort: end the session from the
  TTY (`loginctl terminate-session <id>`; unsaved work is lost).
- **Too many wrong passwords.** pam_faillock locks the account (by default 10 minutes after 3
  failures in 15). The lock screen says until when. Wait, or as root: `faillock --user <you>
  --reset`.
- **A stale lock marker** (shellf locks right after login): `rm /run/user/$(id -u)/shellf/locked`.
- **Notifications stopped.** `busctl --user status org.freedesktop.Notifications` shows who owns
  the name; shellf's bell item says "standby" while another daemon has it.

## Dogfooding (developing it while using it)

The author runs shellf from a git worktree, not from the checkout being edited, because
Quickshell reloads on every file change:

- `~/src/shellf`: the working checkout; one branch per stage, merged to `main` after review.
- `~/.local/share/shellf-live`: a worktree on branch `live`, run by the user unit in
  `dist/shellf.service` (installed in `~/.config/systemd/user/`, which takes precedence over a
  packaged unit of the same name).
- `scripts/promote` tests `main`'s committed tree (`tests/static.sh`, `tests/headless/run.sh`)
  in a throwaway worktree, then fast-forwards `live` and restarts the unit;
  `scripts/rollback` steps back one promotion. Both refuse while the session is locked.
- `scripts/check-live`: a read-only health check of the running shell.
- Hand-overs from the author's previous setup, each with an undo: `scripts/cutover` (from
  the previous shell), `notify-handover` (from mako), `lock-handover` (from swaylock as
  hypridle's lock_cmd). They assume that machine's layout; `docs/cutover.md` is its log.

Full description: `docs/validation.md`, "Dogfooding".

## Development

- Run a copy: `qs -p .` (or `SHELLF_ROOT=$PWD shellf`). Talk to it by PID:
  `qs ipc --pid <pid> call shellf dump`.
- Layers: model (services, state machines) → contract (per component: level, state, label,
  detail, actions) → presentation (debug and plain). See `docs/architecture.md`.
- Tests: `tests/static.sh` (fast: unit tests, layer and rest checks, script sandboxes, the
  config docs being current) and `tests/headless/run.sh` (a headless Sway on a private D-Bus
  bus, fake services; never touches the running session).
- Config docs: edit `config/defaults.mjs` and `config/doc.mjs`, then
  `node scripts/gen-config.mjs`.

## Compositors

- **Hyprland** (0.57, Lua config): primary; workspaces through its IPC.
- **MangoWC**: workspaces through the ext-workspace protocol, the session lock through
  ext-session-lock. Not yet run on it; the checklist is in `docs/validation.md`, "MangoWC".
- Headless **Sway** runs the automatic tests.

## Licence

GNU LGPL 3.0 only, as Quickshell: [`LICENSE`](LICENSE), with the GNU GPL 3.0 text it builds on
in [`LICENSE-GPL`](LICENSE-GPL).
