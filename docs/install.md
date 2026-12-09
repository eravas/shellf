# Install

shellf is the shell only. The whole desktop (packages, compositor and session configs,
launcher, locker, polkit agent, file manager, system services) is installed by the
**dotfiles** repo, which carries shellf as its `shellf/` submodule:

```sh
git clone --recurse-submodules https://github.com/eravas/dotfiles ~/dotfiles
cd ~/dotfiles
./install.sh            # dry run: every package, link, root command and unit it would touch
./install.sh --apply    # AUR packages are listed, not installed, unless --with-aur
```

Its README and `install.sh --help` describe the layers, `--remove`, and `--dev` (the
development machine: links the configs plus `~/.local/bin/shellf` pointing at the live
worktree, no packages or system steps). This page covers shellf itself.

## shellf alone

```sh
scripts/build-package                 # makepkg on the committed HEAD
sudo pacman -U shellf-r*.pkg.tar.zst
systemctl --user enable --now shellf.service
```

It installs the QML tree in `/usr/share/shellf/`, `/usr/bin/shellf` (start, or
`shellf ipc …`, `shellf lock`, `shellf tokens` for this install), the user unit
`/usr/lib/systemd/user/shellf.service` (`ConditionEnvironment=WAYLAND_DISPLAY`;
`OnFailure=`/`Conflicts=waybar.service` for the crash-fallback bar), and docs in
`/usr/share/doc/shellf/`. It never writes to a home directory, so config
(`~/.config/shellf/`) and state (`~/.local/state/shellf/`) survive removal:

```sh
systemctl --user disable --now shellf.service
sudo pacman -R shellf
```

### What a session must provide
- A Wayland compositor with layer-shell that starts `graphical-session.target`. Workspaces
  need Hyprland's IPC or `ext-workspace-v1` (MangoWC, Sway); the lock needs
  `ext-session-lock-v1`; the `windows` tile needs `wlr-foreign-toplevel-management`.
- The session environment in the systemd user manager, with real values:
  `WAYLAND_DISPLAY DISPLAY XDG_CURRENT_DESKTOP XDG_SESSION_TYPE XDG_SESSION_DESKTOP`
  (`dbus-update-activation-environment --systemd …` from the compositor's startup; mango
  imports all but `XDG_SESSION_DESKTOP` itself). Apps inherit it: without
  `XDG_SESSION_TYPE`, Chrome runs under XWayland. If the import lands after shellf started,
  each launch takes missing variables from the user manager
  (`model/lib/scoped-launch.sh`) and shellf re-reads it after start (5 tries, 2 s apart);
  a variable missing there too is warned about once and shown on the config tile.
- logind and a session D-Bus.
- Something that calls the lock: e.g. swayidle `lock` / `before-sleep` running
  `shellf lock || ~/.config/swaylock/lock.sh`, and a bind for `loginctl lock-session`.
- A polkit agent (lxqt-policykit in the session), unless `polkit.enabled` turns shellf's on.
- No other notification daemon holding `org.freedesktop.Notifications` (shellf stays in
  standby and says who owns it; mako is fine as a D-Bus-activated fallback).
- The services for the tiles you want (optdepends below); the rest show as unavailable.

Fonts: IBM Plex (`ttf-ibm-plex`, a dependency) and Germania One, vendored with its OFL
licence in `presentation/ui/fonts/`. shellf does not draw the desktop background: awww does,
driven by the wallpaper tile (`~/.config/shellf/wallpapers`).

## Dependency policy
- **`depends`**: only what shellf can't start or run its core without: Quickshell, the Qt
  modules it imports (`qt6-declarative`), D-Bus, the systemd tools it always calls
  (`systemd-run` for every launch, `loginctl`, `busctl`), PAM (the lock), the shell
  utilities its scripts need, and `ttf-ibm-plex`.
- **`optdepends`**, each with the model that degrades without it: UPower, NetworkManager,
  PipeWire/WirePlumber, BlueZ, UDisks2 and glib2's gdbus, power-profiles-daemon,
  brightnessctl, hyprctl, polkit, the hand-off programs (pavucontrol, blueman,
  bluetoothctl, xdg-open), the terminal, swaylock (lock fallback), awww and ffmpeg (blurred
  lock wallpaper), the icon theme.
- **`shellf-session`** (dotfiles `packages/PKGBUILD`): the full set the desktop uses,
  including those optional ones. Nothing shellf already depends on is repeated.
- **`makedepends`**: `git`. Generated files (`docs/config.md`, `dist/config.example.json`,
  `presentation/common/shadow.png`) are committed, so the build doesn't run node.
- Test-only tools go in no list (docs/validation.md names them).

`tests/scripts/deps.sh` (in `tests/static.sh`, Arch only) maps every program, D-Bus service,
QML import and runtime file shellf uses to its package (`pacman -Qo`) and fails on one in no
list, or a listed package nothing uses. A change that adds any of these updates the PKGBUILD
in the same commit.
