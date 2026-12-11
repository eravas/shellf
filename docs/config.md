# Settings

<!-- Written by scripts/refresh from config/defaults.mjs and config/doc.mjs. Edit those. -->

`~/.config/shellf/config.json`: JSON, and `//` comments are fine. Every key is optional; write down
only what you change. It is read again when you save.

Mistakes are safe. A value that isn't allowed falls back to its default and is named on the bar, as
is a key that doesn't exist. A file that doesn't parse leaves the last good one in force.

[`config.example.json`](../dist/config.example.json) has every key with its default and a comment.
How things *look* is not here but in `presentation/ui/tokens.json`.

**Contents:** [`bar.tiles`](#tiles) · [`bar`](#bar) · [`appearance`](#appearance) · [`compositor`](#compositor) · [`workspaces`](#workspaces) · [`clock`](#clock) · [`battery`](#battery) · [`volume`](#volume) · [`brightness`](#brightness) · [`layout`](#layout) · [`power`](#power) · [`dryRun`](#dryrun) · [`apps`](#apps) · [`notifications`](#notifications) · [`polkit`](#polkit) · [`wallpaper`](#wallpaper) · [`storage`](#storage) · [`deadlines`](#deadlines)

## Tiles

`bar.tiles` is the list of what is on the bar, in order. An entry is a name, or an object with
options. Anything can be left out, repeated or moved.

| Tile | Shows | Click |
|---|---|---|
| `clock` | time and date | the Codex |
| `workspaces` | the workspaces in use | a slot: go there; elsewhere: all of them, and the window layout |
| `windows` | open windows | a window: go there; middle: close it; right: all of them, large |
| `system` | battery, light/dark, power; CPU, memory and disk when its header is clicked | each its own |
| `network` | network and Bluetooth | the astrolabe, the volvelle |
| `audio` | volume and microphone | mute; right: the mixer; wheel: the level |
| `display` | brightness | wheel: the level |
| `battery`, `volume`, `microphone`, `brightness`, `bluetooth`, `power`, `theme` | one of the above on its own | the same |
| `notifications` | how many, or do not disturb; only while there are any | the history |
| `tray` | icons of background apps | all of them, to click |
| `storage` | removable drives (if `storage.enabled`) | mount, open, unlock, remove |
| `config`, `polkit` | only when there is something to say | what it is |
| `decor` | a spacer with an ornament: takes the free room | – |

Options:

| Option | On | Meaning |
|---|---|---|
| `items` | `system`, `network`, `audio`, `display`, `battery` | the rows in it, in order: any of `battery`, `volume`, `microphone`, `brightness`, `network`, `bluetooth` |
| `weight`, `minLength` | `decor` | its share of the free room (default 1); the least it keeps, in px (0) |
| `text` | `decor` | a label instead of the ornament, shown if it fits; `""` leaves it empty |
| `fill` | any | `default`, `alt`, `inverted`, a colour role from tokens.json, or `#RRGGBB` |
| `pattern`, `patternColor` | any | a pattern from tokens.json (`dots`, `stripes`, `checker`, `corners`…), and its colour |

```jsonc
"bar": {
  "edge": "top",
  "tiles": ["clock", "workspaces", "decor", { "type": "system", "items": ["battery", "volume"] }, "power"]
}
```

When the bar is too short, spacers go first, then the tiles in `bar.condenseOrder` shrink, then the
whole bar goes compact.

## `bar`

The bar: one per screen, on the left, right, top, or bottom edge.

| Key | Default | Allowed | Meaning |
|---|---|---|---|
| `bar.edge` | `"left"` | "left", "right", "top", or "bottom" | The screen edge the bar sits on. One chosen in the Codex under Binding is remembered instead, until this is changed. |
| `bar.thickness` | `0` | 0 or 8–400 (px) | The bar's width (left/right) or height (top/bottom); 0 uses the token default for the edge. |
| `bar.compact` | `false` | true or false | Start with the bar compact (tokens.bar.compact). `shellf ipc call shellf bar toggle` switches it while running; that isn't saved. |
| `bar.tiles` | `["clock","workspaces","windows","storage","tray","notifications","polkit","config","decor","display","audio","network","system"]` | list of tile type strings or { type, fill, pattern, patternColor, text, weight, minLength, items } objects | Ordered tiles shown along the bar. Types: clock, workspaces (alias workspace), windows (alias taskbar), storage, tray, notifications, layout, wallpaper, polkit, config, battery, audio (volume and microphone), display (brightness), network (with Bluetooth), system (battery, theme and power; its header shows CPU, memory and disk), volume, microphone, brightness, bluetooth, power, theme, and collapsible decor (alias buffer). Duplicates are allowed; decor tiles share remaining bar space and collapse first when a module expands. |
| `bar.condenseOrder` | `["notifications","tray","workspaces","clock","windows"]` | list of tile type names | Order in which tiles condense when the bar overflows after all decor tiles collapse to 0 (before falling back to compact mode). |

## `appearance`

Colour scheme and how much moves.

| Key | Default | Allowed | Meaning |
|---|---|---|---|
| `appearance.scheme` | `"light"` | "light" (the default) or "dark" | The colour scheme in presentation/ui/tokens.json (anything else uses light, with a notice). |
| `appearance.palette` | `"tokens"` | "tokens" or "wallpaper" | Where the colours come from. tokens: presentation/ui/tokens.json as it is. wallpaper: the same design with 21 colours made from the current wallpaper, again whenever it changes, or from <name>-tokens.json beside the picture if you made one (docs/palette.md; needs nodejs and ffmpeg). |
| `appearance.harmony` | `"wallpaper-pair"` | "wallpaper-pair", "equilateral" or "monochrome" | With the wallpaper palette: where the second colour (alt: workspaces, the Codex ribbon) comes from. wallpaper-pair: the picture's own second colour, or equilateral if it has none. equilateral: a third of the colour wheel from the accent. monochrome: black and white from the picture, colour only where it means something. |
| `appearance.motion` | `"full"` | "full", "reduced" or "none" | How in-bar expansion moves. full: motion tokens from presentation/ui/tokens.json. reduced: nothing moves; the expanded content fades in and out (motion.fadeMs). none: it changes at once. |

## `compositor`

Which compositor back end reads workspaces.

| Key | Default | Allowed | Meaning |
|---|---|---|---|
| `compositor` | `"auto"` | "auto", "hyprland", "ext-workspace" or "none" | auto: Hyprland's IPC when HYPRLAND_INSTANCE_SIGNATURE is set, else the ext-workspace protocol (MangoWC, Sway). none: no workspace back end (dwl and the like): the workspace item says unavailable, everything else works. |

## `workspaces`

The workspace indicator.

| Key | Default | Allowed | Meaning |
|---|---|---|---|
| `workspaces.count` | `6` | 1–20 | Maximum active/occupied workspace slots shown in the collapsed tile; the expanded panel grows automatically up to 20. |
| `workspaces.names` | `[]` | a list of strings | Names for the slots, in order; empty uses the numbers. |

## `clock`

The clock (ticks once a minute, on the minute).

| Key | Default | Allowed | Meaning |
|---|---|---|---|
| `clock.format` | `"HH:mm"` | a Qt time format | The time on the bar, in the format of Qt's formatDateTime (e.g. HH:mm). |
| `clock.dateFormat` | `"ddd d MMM"` | a Qt date format | The date under it. |

## `battery`

Battery thresholds (the item's level).

| Key | Default | Allowed | Meaning |
|---|---|---|---|
| `battery.warnPercent` | `20` | 0–100 | At or below this, the battery item warns. |
| `battery.criticalPercent` | `10` | 0–100, not above warnPercent | At or below this, it is critical. |

## `volume`

Volume buttons and scroll.

| Key | Default | Allowed | Meaning |
|---|---|---|---|
| `volume.step` | `5` | 1–50 (%) | One scroll notch or button press. |

## `brightness`

Brightness buttons and scroll.

| Key | Default | Allowed | Meaning |
|---|---|---|---|
| `brightness.step` | `5` | 1–50 (%) | One scroll notch or button press. |

## `layout`

The layout button in the workspaces panel (Hyprland: the active workspace's layout; MangoWC: the active one).

| Key | Default | Allowed | Meaning |
|---|---|---|---|
| `layout.cycle` | `["dwindle","scrolling"]` | a list of Hyprland window layout names | The Hyprland window layouts the button switches between on the active workspace, in order. |
| `layout.mangoCycle` | `["dwindle","scroller"]` | a list of MangoWC layout names | The MangoWC layouts the button switches between, in order (e.g. dwindle, scroller). |

## `power`

The power menu (logout, reboot, power off).

| Key | Default | Allowed | Meaning |
|---|---|---|---|
| `power.confirmMs` | `10000` | 1000–120000 (ms) | How long a logout, reboot or power-off confirm waits. |

## `dryRun`

Development switch.

| Key | Default | Allowed | Meaning |
|---|---|---|---|
| `dryRun` | `false` | true or false | Actions on system services (session, power profile, Wi-Fi, Bluetooth, layout) are logged, not done. The test harness forces it on (SHELLF_DRY_RUN=1). |

## `apps`

Programs shellf hands off to. Each is a command and its arguments, as a list.

| Key | Default | Allowed | Meaning |
|---|---|---|---|
| `apps.terminal` | `["kitty"]` | a command (list of strings) | An argv prefix that runs the rest as a command: ["kitty"], ["foot"], ["alacritty", "-e"]. nmtui and bluetoothctl run in it. |

## `notifications`

The notification server (org.freedesktop.Notifications).

| Key | Default | Allowed | Meaning |
|---|---|---|---|
| `notifications.enabled` | `true` | true or false | Run the server. SHELLF_NOTIFICATIONS=off in the environment turns it off whatever this says. |
| `notifications.dnd` | `false` | true or false | Start in do-not-disturb (the bar toggles it at runtime; critical notifications still pop up). |
| `notifications.timeoutMs` | `5000` | 1000–600000 (ms) | How long a popup shows when the sender leaves it to the server. |
| `notifications.historyMax` | `50` | 1–500 | The history keeps at most this many; older ones expire. |
| `notifications.popupsMax` | `4` | 1–10 | At most this many popups at once; the oldest go to history. |
| `notifications.savedMax` | `50` | 0–500 | The history kept across restarts ($XDG_STATE_HOME/shellf/notifications.json); 0 = don't save. |
| `notifications.savedDays` | `7` | 1–365 | Saved notifications older than this are dropped. |

## `polkit`

The polkit authentication agent.

| Key | Default | Allowed | Meaning |
|---|---|---|---|
| `polkit.enabled` | `false` | true or false | shellf's own polkit agent. Off by default: an external agent (lxqt-policykit) keeps working through a shell crash or reload. |
| `polkit.timeoutMs` | `120000` | 2000–600000 (ms) | One password prompt waits this long, then the request is cancelled. |

## `wallpaper`

The wallpapers listed in the Codex under Illumination: every image in one folder, shown by awww (awww-daemon, the session's awww.service).

| Key | Default | Allowed | Meaning |
|---|---|---|---|
| `wallpaper.dir` | `""` | a folder ("" = the default) | The folder whose images are the wallpapers. Default: $XDG_CONFIG_HOME/shellf/wallpapers (~/.config/shellf/wallpapers). A leading ~ is your home. Changes are picked up as they happen; the first image by name is the default. |
| `wallpaper.transition` | `"fade"` | "none", "simple", "fade", "left", "right", "top", "bottom", "wipe", "wave", "grow", "center", "any", "outer" or "random" | awww's transition when switching (its --transition-type). |
| `wallpaper.durationMs` | `1000` | 0 to 10000 | How long the transition takes, in milliseconds. |
| `wallpaper.resize` | `"crop"` | "crop", "fit", "stretch" or "no" | How awww fits the image to the screen: crop fills it, fit keeps the whole image, stretch ignores the aspect ratio, no leaves it as it is. |

## `storage`

Removable storage (UDisks2).

| Key | Default | Allowed | Meaning |
|---|---|---|---|
| `storage.enabled` | `true` | true or false | Run the in-shell UDisks2 storage monitor and mount/unlock UI. Set false when offloading removable mounts and LUKS unlock to pcmanfm-qt + udisksctl. |
| `storage.automount` | `false` | true or false | Mount a new, unencrypted volume that UDisks2 marks HintAuto when it appears. LUKS volumes are never unlocked on their own. |

## `deadlines`

Upper bounds on every wait (IPC, D-Bus, processes). Raise them on a slow machine.

| Key | Default | Allowed | Meaning |
|---|---|---|---|
| `deadlines.serviceReadyMs` | `8000` | 100–120000 (ms) | How long a service may take to answer at start before it is shown as unavailable. |
| `deadlines.processMs` | `3000` | 100–120000 (ms) | The default bound on one helper process (busctl, gdbus, hyprctl …). |
