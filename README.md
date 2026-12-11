# shellf

A bar and its overlays for Wayland, drawn as a witch's field notes: built on
[Quickshell](https://quickshell.org), made for MangoWC, at home on Hyprland.

- **The bar**: one per screen, on any edge, made of tiles in the order you like. Tiles open in place.
- **The Codex**: out of the clock, a book of seven chapters: calendar, network, Bluetooth, sound,
  colours and wallpaper, the bar itself, the session.
- **Also**: notifications, a keybind sheet, a login screen, and a palette taken from your wallpaper
  that the rest of the desktop follows.

It shows what is wrong instead of going blank, and draws nothing while nothing changes.

It is one part of a desktop. The launcher, lock, file manager and configs around it are in
[dotfiles](https://github.com/eravas/dotfiles), which installs everything. Start there unless you
want only the bar.

## Only the bar

```sh
git clone https://github.com/eravas/shellf && cd shellf
scripts/build-package                        # an Arch package, from the last commit
sudo pacman -U shellf-*.pkg.tar.zst
systemctl --user enable --now shellf.service
```

Your session has to:

- run a compositor with layer-shell that starts `graphical-session.target` and hands
  `WAYLAND_DISPLAY`, `XDG_CURRENT_DESKTOP`, `XDG_SESSION_TYPE` and `XDG_SESSION_DESKTOP` to systemd
  (`dbus-update-activation-environment --systemd …` at its start);
- have something that locks when logind asks (swayidle with a locker), and a polkit agent;
- leave `org.freedesktop.Notifications` free, or set `notifications.enabled` to false.

Everything else is optional: `pacman -Qi shellf` lists which package brings which tile to life.
Without it the tile says what is missing.

| Compositor | |
|---|---|
| MangoWC | everything |
| Hyprland | everything |
| others with `ext-workspace-v1` (Sway…) | all but the window layout switch |
| the rest | `"compositor": "none"`: all but workspaces |

## Use

Click, scroll, or use the keyboard: after `bar focus`, arrows or Tab walk the bar, Enter opens, Esc
leaves. The Codex is prose: type an underlined word (or Tab to it) and press Enter to use it. Up and
Down turn the page, and so do 1–7 where no word starts with the digit and no number can be typed.

`shellf ipc call shellf <what>`, for key binds and scripts:

| | |
|---|---|
| `popover <tile> ''` | open or close a tile's panel |
| `codex ''`, `codex aether` | the Codex, where you left it or at a chapter: `almanac` `aether` `familiars` `resonance` `illumination` `binding` `colophon` |
| `bar focus`, `bar toggle` | keyboard on the bar; compact or not |
| `key volume up` | as a hardware key: `volume`, `microphone`, `brightness`; `up`, `down`, `toggleMute` |
| `theme toggle` | or `light`, `dark`, `sync` (write the other programs' colours again) |
| `cheatsheet`, `powerMenu` | |
| `invoke <component> <action> '<json>'` | anything a button can do |
| `dump` | everything the bar knows, as JSON |

It exits 0 if done, 1 if refused, 2 if there is no such thing, and 255 if shellf isn't running, so a
bind can fall back: `timeout 1 shellf ipc call shellf key volume up || wpctl …`.

Also `shellf palette [picture]` (colours from the wallpaper or a picture; `--show` only shows them) and `shellf tokens` (which
colour file is in use).

## Change

- **What it does**: `~/.config/shellf/config.json`; every key is in [docs/config.md](docs/config.md).
- **How it looks**: `presentation/ui/tokens.json`, or your wallpaper: [docs/palette.md](docs/palette.md).

## Work on it

[docs/architecture.md](docs/architecture.md) · [docs/development.md](docs/development.md) ·
[docs/quickshell.md](docs/quickshell.md) (what Quickshell and the compositors really do)

## Licence

LGPL-3.0-only, like Quickshell: [LICENSE](LICENSE), with the GPL text it builds on in
[LICENSE-GPL](LICENSE-GPL). Germania One is included under its
[OFL](presentation/ui/fonts/OFL.txt).
