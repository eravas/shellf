# Configuration reference

Generated from `config/defaults.mjs` (the defaults) and `config/doc.mjs` (the words) by
`node scripts/gen-config.mjs`; `tests/static.sh` fails if this file is out of date. Don't
edit it by hand.

The file is `~/.config/shellf/config.json` (or `$SHELLF_CONFIG`): JSON, plus `//` comments.
Every key is optional. A missing file means all defaults; an invalid value falls back to its
default and is reported in the bar's config item (never a silent blank); an unknown key is
reported and ignored. shellf reloads the file when it changes. A commented example with
every key: `dist/config.example.json` (packaged as
`/usr/share/doc/shellf/config.example.json`).

## `bar`

The bar: one per screen, on the left, right, top, or bottom edge.

| Key | Default | Allowed | Meaning |
|---|---|---|---|
| `bar.edge` | `"left"` | "left", "right", "top", or "bottom" | The screen edge the bar sits on. |
| `bar.thickness` | `0` | 0 or 8–400 (px) | The bar's width (left/right) or height (top/bottom); 0 uses the token default for the edge. |
| `bar.compact` | `false` | true or false | Start with the bar compact (tokens.bar.compact). `shellf ipc call shellf bar toggle` switches it while running; that isn't saved. |
| `bar.tiles` | `["clock","workspaces","windows","storage","tray","notifications","polkit","config","decor","display","audio","network","system"]` | list of tile type strings or { type, fill, pattern, patternColor, text, weight, minLength, items } objects | Ordered tiles shown along the bar. Types: clock, workspaces (alias workspace), windows (alias taskbar), storage, tray, notifications, layout, wallpaper, polkit, config, battery, audio (volume and microphone), display (brightness), network (with Bluetooth), system (battery, theme and power; its header shows CPU, memory and disk), volume, microphone, brightness, bluetooth, power, theme, and collapsible decor (alias buffer). Duplicates are allowed; decor tiles share remaining bar space and collapse first when a module expands. |
| `bar.condenseOrder` | `["notifications","tray","workspaces","clock","windows"]` | list of tile type names | Order in which tiles condense when the bar overflows after all decor tiles collapse to 0 (before falling back to compact mode). |

## `appearance`

Colour scheme and how much moves.

| Key | Default | Allowed | Meaning |
|---|---|---|---|
| `appearance.scheme` | `"light"` | "light" (the default) or "dark" | The colour scheme in presentation/ui/tokens.json (anything else uses light, with a notice). |
| `appearance.palette` | `"tokens"` | "tokens" or "wallpaper" | Where the colours come from. tokens: presentation/ui/tokens.json as it is. wallpaper: the same design in the current wallpaper's colours, made again whenever it changes (`shellf palette` does it by hand); every program that follows the theme follows. |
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

## Configuration flow (two layers)

`shellf` splits behaviour and bar composition (`~/.config/shellf/config.json`) from visual styling (`presentation/ui/tokens.json`):

- **Behaviour & tiles (`config.json`):** Read via `Config.qml` → `config/parse.mjs` (supports JSON + `//` line comments) and reloaded live on save. A parse error keeps the last good config; an invalid key falls back alone to `config/defaults.mjs` and reports its key on the bar's `config` tile.
- **Visual tokens (`presentation/ui/tokens.json`, or `$SHELLF_TOKENS_PATH`):** Loaded by `presentation/ui/TokenLoader.qml` → `Tokens` singleton, checked by `presentation/ui/tokens.mjs` (falling back to built-in `DEFAULT_TOKENS` on error). Holds semantic light/dark color roles (`schemes.light|dark.color`), typography, spacing, auto-thickness defaults (`bar.expanded`: `96`, `bar.compact`: `56`, `bar.horizontal`: `44`, `bar.horizontalCompact`: `34`, `bar.panelWidth`: `268`), dynamic `Canvas` patterns (`none`, `dots`, `stripes`, `stripesReverse`, `horizontal`, `checker`, `dashed`, `corners`, `plusCorners`), and `decor` defaults (stripped by default: `"none"` patterns and empty `decorText`).
- **Runtime theme sync:** Clicking the `theme` tile (or `shellf ipc call shellf theme toggle|light|dark|sync`) persists the scheme to `$XDG_STATE_HOME/shellf/theme.json` and regenerates external app theme files (`qt6ct`, `rofi`, `waybar`, `hyprlock`) directly from the active `tokens.json`.

## Bar tiles (`bar.tiles`) & 4-edge layout

Each entry in `bar.tiles` is either a tile type string or an object (`{ "type": ... }`), rendered in order along `bar.edge` (`"left"`, `"right"`, `"top"`, or `"bottom"`). Set `bar.thickness: 0` (the default) to use the orientation-appropriate token thickness automatically (`96`/`56` vertical, `44`/`34` horizontal).

- **Tile types:** `clock`, `workspaces` (alias `workspace`), `windows` (alias `taskbar`), `storage`, `tray`, `notifications`, `layout`, `wallpaper`, `polkit`, `config`, the groups `battery`, `audio`, `display`, `network` and `system`, single rows `volume`, `microphone`, `brightness`, `bluetooth`, the buttons `power`, `theme`, and `decor` (alias `buffer`). Duplicate tiles are supported.
- **Per-tile options:**
  - Any tile: `fill` (`"default"` = surface, `"alt"`, `"inverted"` = well, one of the 19 colour roles such as `"ground"` or `"recess"`, or `#RRGGBB`/`#AARRGGBB`), `pattern` (pattern name or inline spec), `patternColor` (role or hex).
  - Groups (`battery`, `audio` = volume and microphone, `display` = brightness, `network` = network and Bluetooth): `items` picks other rows, any ordered subset of `["battery", "volume", "microphone", "brightness", "network", "bluetooth"]`. A group's header takes the colour of its strongest state.
  - `system`: battery, the theme switcher and power menu; its header (or `shellf ipc call shellf invoke system toggle '{}'`) shows or hides CPU, memory and root disk use, which are read only while shown. With `items` it is a plain group instead.
  - `decor` tile: `text` (label shown when large enough), `weight` (share of free bar space, default `1`), `minLength` (minimum px before extra space distribution, default `0`).
- **Collapsible decor reflow:** `decor` tiles expand to fill free space along the bar and collapse first when a module expands in-bar (`layoutTiles()` / `expandTiles()` in `presentation/common/regions.mjs`). Non-decor tiles shift only after reachable `decor` tiles have collapsed cleanly.

Example horizontal top bar with custom tiles:

```jsonc
{
  "bar": {
    "edge": "top",
    "thickness": 0,
    "tiles": [
      "clock",
      { "type": "decor", "text": "BRT/CRG-02", "pattern": "plusCorners", "fill": "ground", "weight": 1 },
      "workspaces",
      { "type": "decor", "weight": 1 },
      { "type": "system", "items": ["battery", "volume", "network"] },
      "power",
      "theme"
    ]
  }
}
```

## Step-by-step setup & examples

1. **Create `~/.config/shellf/config.json`:** copy the commented example (from the package or repo) or start with a minimal file containing only the keys you want to override:

```sh
mkdir -p ~/.config/shellf
# Full commented defaults (packaged install):
cp /usr/share/doc/shellf/config.example.json ~/.config/shellf/config.json
# Or from a source checkout:
cp dist/config.example.json ~/.config/shellf/config.json
```

2. **Edit & reload live:** save changes to `bar.edge`, `bar.thickness` (`0` = token auto-size), `bar.compact`, `bar.tiles`, or `appearance.scheme`. `shellf` watches `config.json` and applies valid keys immediately without a restart.
3. **Verify configuration state:** unknown keys, type errors, or range errors trigger the bar's `config` tile and leave the remaining valid keys active. Inspect the active config and any warnings anytime with:

```sh
shellf ipc call shellf dump | jq .config
```

4. **Customize colours, patterns, and decor defaults (`tokens.json`):** copy `presentation/ui/tokens.json` (or `/usr/share/shellf/presentation/ui/tokens.json` if packaged) and point `$SHELLF_TOKENS_PATH` at your copy (for example in `~/.config/environment.d/10-shellf.conf`), then sync external app themes (`qt6ct`, `rofi`, `waybar`, `hyprlock`):

```sh
cp presentation/ui/tokens.json ~/.config/shellf/tokens.json
# In ~/.config/environment.d/10-shellf.conf:
# SHELLF_TOKENS_PATH=$HOME/.config/shellf/tokens.json
shellf ipc call shellf theme sync
```

### Vertical right-edge example (`~/.config/shellf/config.json`)

Minimal override placing the bar on the right edge with two weighted `decor` buffers (one carrying `BRT/CRG-02` and `plusCorners`), a duplicate `clock` tile, and a focused 2-row `system` group:

```jsonc
{
  "appearance": { "scheme": "dark" },
  "bar": {
    "edge": "right",
    "thickness": 0,
    "tiles": [
      "clock",
      "workspaces",
      { "type": "decor", "text": "BRT/CRG-02", "pattern": "plusCorners", "fill": "ground", "weight": 2, "minLength": 60 },
      "notifications",
      { "type": "decor", "weight": 1 },
      { "type": "system", "items": ["battery", "volume"] },
      "power",
      "theme"
    ]
  }
}
```

### Horizontal top-bar example (`~/.config/shellf/config.json`)

Auto-sized `44` px top bar (`34` px when compact) with windows + workspaces on the left, collapsible spacer in the middle, and quick status controls on the right:

```jsonc
{
  "bar": {
    "edge": "top",
    "thickness": 0,
    "tiles": [
      "clock",
      "workspaces",
      "windows",
      { "type": "decor", "weight": 1 },
      "tray",
      "notifications",
      { "type": "system", "items": ["battery", "volume", "microphone", "network", "bluetooth"] },
      "power",
      "theme"
    ]
  }
}
```

### Enabling default patterns/decor globally (`~/.config/shellf/tokens.json` excerpt)

```jsonc
{
  "decor": {
    "platePattern": "dots",
    "clockPattern": "corners",
    "workspacePattern": "stripes",
    "dockPattern": "plusCorners",
    "decorTilePattern": "plusCorners",
    "decorText": "BRT/CRG-02"
  }
}
```
