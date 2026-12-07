# Install

Two ways in: the whole desktop with one script, or shellf alone as a package.

## The whole desktop: `install.sh`

```sh
git clone https://github.com/eravas/shellf.git && cd shellf
./install.sh                 # dry run: prints every action, changes nothing
./install.sh --apply         # install
./install.sh --remove        # dry run of the removal
./install.sh --remove --apply
```

Both directions are safe to run twice. Without `--apply` nothing changes. Root commands go
through `sudo`, and each system-level one is asked first.

**No AUR by default.** Without `--with-aur` (or `--withAUR`) the script never installs yay or
an AUR package. It prints `dist/arch/session/aur.txt`: what each package is for, which are
installed, and the `yay` command to install them yourself. Everything else installs without
them. A config for an AUR program (mango's) is still linked, and the summary says the
program is missing. With `--with-aur` it installs yay from the AUR (git clone, `makepkg -si`)
if it's missing, then everything in `aur.txt`.

What it does, in order:
1. Checks it's Arch with pacman, and installs `base-devel` and `git` if they're missing.
2. AUR packages: only with `--with-aur` (above).
3. Builds `shellf` and `shellf-session` from the **committed HEAD** (`scripts/build-package`,
   `--session`) and installs both with `pacman -U`, which also installs their repository
   dependencies. Skipped when the installed versions are HEAD's.
4. Links each directory of `session/config/` into `$HOME` with `stow --no-folding` (files are
   links; directories stay real, so nothing a program writes lands in the repository). A file
   in the way is moved to `<name>.pre-shellf-<date>`.
5. The root commands in `session/system.md` (enabling greetd, NetworkManager, Bluetooth,
   power-profiles-daemon), each after a prompt, skipped when already done.
6. Enables the session's user units (swayidle, shellf, lxqt-policykit, awww, cliphist) for the next login.

Every change is recorded in `$XDG_STATE_HOME/shellf-install/install.log`. `--remove`
disables the units it enabled, unlinks (only links that point into this repository) and
puts back what it moved aside, undoes the system commands it ran (each asked first), then
runs `pacman -Rns shellf-session shellf`. It leaves yay and AUR packages installed and lists
them. It never touches what shellf writes (`~/.local/state/shellf`). `~/.config/shellf` holds
only the config link.

## Development mode: `install.sh --dev`

For a machine that runs shellf from the live worktree (`~/.local/share/shellf-live`, moved by
`scripts/promote`) instead of the package. The session configs call only
`shellf <subcommand>` on PATH (`shellf lock`, `shellf ipc …`), never a path inside a tree, so
the same configs serve both:

```sh
./install.sh --dev                    # dry run
./install.sh --dev --apply            # link the configs and ~/.local/bin/shellf
./install.sh --dev --remove --apply   # unlink both, put back what was moved aside
```

- `~/.local/bin/shellf` (from `session/dev/`) runs the worktree's `dist/shellf` with
  `SHELLF_ROOT` set to it: the same subcommands as the packaged `/usr/bin/shellf`.
- The same backup log and `--remove` as the packaged path. No packages, AUR or system steps:
  `--dev --remove` never removes packages.
- PATH: swayidle's unit sets `~/.local/bin` first itself (the lock path). hyprland.lua prepends
  it to Hyprland's PATH, which Hyprland imports into the user manager. `environment.d/10-shellf.conf`
  sets `~/.local/bin` first on `PATH` and `QT_QPA_PLATFORMTHEME=qt6ct` for user services, and
  MangoWC's `config.conf` binds prepend `~/.local/bin` and export `QT_QPA_PLATFORMTHEME=qt6ct`.
- Safe on the development machine. It replaces the live compositor configs with links to
  the repository's copies (the originals are kept as `*.pre-shellf-<date>`), and Hyprland
  reloads its config at once. Read the dry run first.

## The layers

| layer | what | owned by | removal |
|---|---|---|---|
| `shellf` | the shell: `/usr/share/shellf`, `/usr/bin/shellf`, the user unit, docs | pacman (`dist/arch/PKGBUILD`) | `pacman -R shellf` |
| `shellf-session` | a meta-package with no files: its `depends=` is the desktop (compositors, login, idle and lock, audio, network, fonts, tools) | pacman (`dist/arch/session/PKGBUILD`) | `pacman -Rns shellf-session` removes what it pulled in that nothing else needs |
| configs | `hypr`, `mango`, `swayidle`, `swaylock`, `swaync`, `lxqt-policykit`, `qt6ct`, `fuzzel`, `awww`, `environment`, `kitty`, `fontconfig`, `shellf` | `install.sh` (stow, `session/config/`) | `install.sh --remove` |
| system | enabled system services | `install.sh` (`session/system.md`) | `install.sh --remove`, each asked |

AUR packages are never in `depends=`, so the meta-package installs on a machine with no AUR
packages. They're in `optdepends=` and `aur.txt`. Neither package writes into a home
directory.

## Dependency policy

- **shellf `depends`**: only what shellf can't start or run its core without: Quickshell, the
  Qt modules it imports (`qt6-declarative`), D-Bus, the systemd tools it always calls
  (`systemd-run` for every launch, `loginctl`, `busctl`), PAM (the lock screen), and the shell
  utilities its scripts need.
- **shellf `optdepends`**, each with a reason: everything shellf does without, showing an
  `unavailable`/`absent`/`error` state or disabling an action: UPower, NetworkManager,
  PipeWire/WirePlumber, BlueZ, UDisks2 and glib2's gdbus, power-profiles-daemon,
  brightnessctl, hyprctl, polkit, the hand-off programs (pavucontrol, blueman, bluetoothctl,
  xdg-open), the terminal, fuzzel, swaylock as the lock fallback, awww and ffmpeg (blurred
  lockscreen wallpaper cache), the icon theme. The reason names the model that degrades.
- **`shellf-session` `depends`**: the full set the desktop uses, including those optional
  ones, so the one-script install gets everything while shellf alone stays installable on a
  leaner system. Nothing shellf already depends on is repeated.
- **`makedepends`**: what building needs (`git`). The generated files (`docs/config.md`,
  `dist/config.example.json`, `presentation/common/shadow.png`, and `session/config/`
  external themes) are committed, so the build doesn't run node.
- Test-only tools go in no list: docs/validation.md names them.

`tests/scripts/deps.sh` (run by `tests/static.sh`) extracts every program shellf runs, every
D-Bus service, every QML import and every runtime file it reads from a package. It maps each
to its owning package (`pacman -Qo`) and fails if one is in no list, or if shellf's lists name
a package nothing uses. A change that adds any of these updates a PKGBUILD in the same commit.

## shellf alone

```sh
scripts/build-package && sudo pacman -U shellf-r*.pkg.tar.zst
systemctl --user enable --now shellf.service
```

What a session must provide for it:
- A Wayland compositor with layer-shell that starts `graphical-session.target` and imports
  `WAYLAND_DISPLAY` into the systemd user manager (Hyprland's `start-hyprland` and mango both
  do). Workspaces need Hyprland's IPC or `ext-workspace-v1`; the lock needs
  `ext-session-lock-v1`.
- The session environment in the systemd user manager:
  `WAYLAND_DISPLAY DISPLAY XDG_CURRENT_DESKTOP XDG_SESSION_TYPE XDG_SESSION_DESKTOP`, real values
  (`dbus-update-activation-environment --systemd …` from the compositor's startup; mango imports
  all but `XDG_SESSION_DESKTOP` itself). Apps shellf launches inherit its environment: without
  `XDG_SESSION_TYPE`, Chrome runs under XWayland. If the import lands after shellf started
  (possible on Hyprland, which starts its session target itself), each launch takes the missing
  ones from the user manager's environment (`model/lib/scoped-launch.sh`), and shellf re-reads
  it after start (5 tries, 2 s apart). Only a variable missing there too is warned about once
  and shown on the config item (degraded).
- A user session with logind (lock, suspend, logout) and a session D-Bus.
- Something that calls the lock: `swayidle`'s `lock` and `before-sleep` run
  `~/.config/swaylock/lock.sh` directly on MangoWC (no shell reload risk) and
  `shellf lock || ~/.config/swaylock/lock.sh` on Hyprland, alongside keybinds calling
  `loginctl lock-session`, `shellf ipc call shellf launcher`, and `swaync-client -t -sw`
  (or `shellf ipc call shellf popover notifications ''`).
- A polkit agent (`lxqt-policykit` in `shellf-session`, styled via `qt6ct`), unless you turn
  on shellf's own (`polkit.enabled`).
- No other notification daemon when shellf owns `org.freedesktop.Notifications` (in `shellf-session`,
  `session/config/shellf/.config/shellf/config.json` sets `notifications.enabled: false` and `storage.enabled: false`
  so `swaync` handles notifications on `SUPER+N` and `pcmanfm-qt` + `udisksctl` handle removable drives).
- The services for whichever items you want (the optdepends above). The rest show as
  unavailable.

The default scheme is `light` (`"appearance": {"scheme": "dark"}` for dark, or toggle at
runtime via the standalone `theme` bar tile, which also syncs `gsettings` system color-scheme
plus `qt6ct`, `swaylock`, `swaync`, and `fuzzel` configs; on startup, reload, or
`shellf ipc call shellf theme sync`, `shellf` also regenerates changed external theme files
under `$XDG_CONFIG_HOME` directly from `presentation/ui/tokens.json` — or
`$SHELLF_TOKENS_PATH`; already-open Qt6 apps like `pcmanfm-qt` may need reopening to pick up
palette changes). Its fonts are IBM Plex (`ttf-ibm-plex`, a dependency) and Germania One,
bundled under [`presentation/ui/fonts/`](file:///home/harsh/src/shellf/presentation/ui/fonts).
Bar orientation (`"bar.edge": "left" | "right" | "top" | "bottom"`), auto-thickness
(`"bar.thickness": 0`), and tile order/variants (`"bar.tiles"`) are configured in
`config.json`; `shellf` does not draw the desktop background — that stays with `awww`
(`awww.service`, controlled by `shellf`'s wallpaper switcher reading
`~/.config/shellf/wallpapers`, falling back to a plain black background when empty; when an
image is active and `ffmpeg` is installed, `WallpaperModel` pre-caches a slightly blurred
copy at `~/.cache/shellf/lock-wallpaper.png` for `swaylock`).
