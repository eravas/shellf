# Grimoire Wallpaper-to-Tokens Generator (`gen-wallpaper-tokens.mjs`)

A zero-dependency Node.js script that extracts a palette from any wallpaper image and programmatically generates **21 pure semantic UI tokens** for both **Dark (Obsidian)** and **Light (Parchment)** schemes in `shellf/presentation/ui/tokens.json`.

---

## 1. What the Script Does

1. **Decodes & Downsamples the Wallpaper**: Scales the image to `96×96` RGB using whichever local CLI decoder is present (`magick`, `convert`, `ffmpeg`, or `python3` + Pillow).
2. **Clusters in OKLab**: Runs deterministic k-means++ (`K = 14`) in perceptual OKLab space to find the wallpaper's dominant background atmosphere, hero accent, optional secondary accent, and overall chroma mood.
3. **Applies a Three-Tier Derivation Model**:
   - **Tinted Neutrals** inherit only a subtle tint of the wallpaper's background hue on a locked Lightness ladder.
   - **Free Expressive Tokens (`accent`, `alt`)** follow the wallpaper freely across all `360°` using color-theory harmony math.
   - **Hue-Locked Semantic Tokens (`critical`, `ok`, `warn`, `notice`, `magic`, `info`)** stay inside strict perceptual hue corridors so UI state indicators and Foot's named ANSI colors never drift into the wrong color family.
4. **Solves WCAG 2.1 Contrast**: Adjusts Lightness ($L$) while holding Hue ($H$) fixed and gamut-mapping Chroma ($C$) back into sRGB so every text/surface pair meets AA (`≥ 4.5:1`) or AAA (`≥ 7.0:1` for primary `ink`).
5. **Previews or Updates `tokens.json`**: Prints a side-by-side truecolor terminal swatch table by default, or updates `schemes.light.color` and `schemes.dark.color` in place with `--write`.

### Usage
```bash
# Preview Dark & Light tokens in terminal (dry-run)
node gen-wallpaper-tokens.mjs ~/wallpapers/engraving.png

# Choose harmony rule for `alt` (split-comp | complementary | triadic | analogous)
node gen-wallpaper-tokens.mjs ~/wallpapers/forest.jpg --harmony triadic

# Write directly to shellf's tokens.json and propagate to Foot/Rofi/Neovim/MangoWC
node gen-wallpaper-tokens.mjs ~/wallpapers/forest.jpg --write --tokens ~/src/shellf/presentation/ui/tokens.json
~/src/dotfiles/sync-themes.sh

# Test without an image using manual hex seeds
node gen-wallpaper-tokens.mjs --seed "#3A7D44" --bg "#1B2420" --harmony split-comp
```

---

## 2. Color Theory & Math Behind It

### Why OKLab / OKLCH (Instead of HSL or RGB)
- **True perceptual lightness ($L$)**: Two colors with the same $L$ have matching visual weight regardless of hue (unlike HSL, where yellow at `L=50%` looks blinding and blue at `L=50%` looks dark).
- **Hue stability ($H$)**: Gamut-mapping or adjusting contrast by changing $L$ and $C$ never shifts blue into purple or red into pink.
- **Mood cohesion ($C_{\text{mood}}$)**: The script measures the wallpaper's median chromaticity (`clamped to [0.09, 0.21]`). Muted woodcuts produce restrained, paper-like accents; vibrant artwork produces livelier accents—without breaking contrast.

### How `accent` and `alt` Are Calculated
- **`accent` (Free Hero)**: Selected by maximizing $C^{1.4} \cdot \sqrt{\text{area}} \cdot (1 - |L - 0.56|)$. This picks a visually prominent chromatic color while ignoring 1-pixel noise and washed-out highlights/shadows. Monochrome wallpapers fall back cleanly to warm vermilion (`H = 42°`).
- **`alt` (Color-Theory Counterpoint)**: Computed from $H_{\text{accent}}$ using one of four harmonic transforms:
  - `split-comp` *(default)*: $+150°$ or $+210°$. Picks whichever branch sits closer to a natural secondary color in the wallpaper, or—if none exists—whichever branch has cleaner separation from `critical` (`358°`) and `magic` (`308°`).
  - `complementary`: $+180°$ (maximum contrast across the wheel).
  - `triadic`: $+120°$ (balanced three-way energy).
  - `analogous`: $+35°$ (quiet, editorial, near-monochrome cohesion).

### How Locked Semantic Tokens Stay Harmonized
For `critical`, `ok`, `warn`, `notice`, `magic`, and `info`:
1. **Pull first**: If any wallpaper cluster with $C \ge 0.05$ falls inside that token's OKLCH hue corridor, the script adopts its exact hue.
2. **Synthesize if absent**: Starts from the corridor's baseline hue, nudges it gently (`±8°` max) toward the wallpaper's background hue ($H_{\text{bg}}$) for temperature cohesion, clamps strictly inside the corridor, and applies $C_{\text{mood}}$.

---

## 3. Token Breakdown (21 Semantic Tokens)

No terminal- or app-specific token names are required in `tokens.json`. Adding **`warn`** (amber/yellow) and **`notice`** (blue) gives every semantic UI state its own slot and cleanly decouples Foot's 6 named chromatic ANSI colors from `accent` and `alt`.

### Tier 1 — Tinted Neutrals (10 Tokens)
| Token | Role & Typical Use Cases |
| :--- | :--- |
| `ground` | Primary canvas & terminal background (`Foot`, `Neovim Normal`, Codex backdrop). |
| `surface` | Elevated bar tiles, popovers, Rofi window, Telescope & floating menus. |
| `recess` | Recessed list rows, inactive buffer tabs, Rofi prompt bar, `CursorLine`. |
| `well` | Deep obsidian contrast wells: `01 CLK` almanac, inline 15-tick `VOL`/`BRI` gauges, active selections, `NORMAL` mode pill, Foot `regular0`. |
| `wellInk` | High-contrast foreground text/icons rendered on `well`. |
| `ink` | Primary body text, active gauge ticks, Foot foreground & `regular7` (`≥ 7.0:1` AAA). |
| `inkMuted` | Secondary labels, inactive tabs, comments, metadata (`≥ 4.5:1` AA). |
| `inkGhost` | Subtle strip codes (`01 CLK`), line numbers, disabled/empty indicators, Foot `bright0`. |
| `line` | Hairline `1px` internal dividers, inactive borders, dashed `decor` spacer. |
| `frame` | Structural `1.5px` plate & window borders (`Bar`, `Popover`, `Rofi`, `FloatBorder`). |

### Tier 2 — Free Wallpaper-Driven Accents (4 Tokens)
| Token | Hue Rule | Role & Typical Use Cases |
| :--- | :--- | :--- |
| `accent` | Free (`0°–360°`) | Primary wallpaper highlight: active borders, focus rings, cursor, active Astrolabe beacon, `06 NTF` badge, `COMMAND` mode pill, Alpha splash header. |
| `accentInk` | Auto WCAG | Automatically chosen dark or light ink for `≥ 4.5:1` contrast on `accent`. |
| `alt` | Free (Harmonic) | Color-theory counterpoint to `accent`: strictly reserved for `02 WRK` workspaces, Codex swallowtail ribbon bookmark, and `NvimTree` sidebar. |
| `altInk` | Auto WCAG | Automatically chosen dark or light ink for `≥ 4.5:1` contrast on `alt`. |

### Tier 3 — Hue-Locked Semantic States (7 Tokens)
| Token | OKLCH Corridor | UI Role & Typical Use Cases | Foot ANSI Slot |
| :--- | :--- | :--- | :--- |
| `critical` | Red `345°–25°` | Errors, `DiagnosticError`, `git delete`, muted MIC strikethrough, poweroff, `REPLACE` mode. | `regular1` (Red) |
| `criticalInk` | Auto WCAG | High-contrast ink on `critical` fills (buttons, `REPLACE` pill). | — |
| `ok` | Green `135°–165°` | Connected Bluetooth Volvelle links, `git add`, strings, `INSERT` mode, healthy states. | `regular2` (Green) |
| `warn` | Amber `75°–105°` | Low battery, weak signal, `DiagnosticWarn`, `git change`, modified buffers. | `regular3` (Yellow) |
| `notice` | Blue `245°–272°` | Non-urgent notices, directories, active device badges, informational highlights. | `regular4` (Blue) |
| `magic` | Purple `295°–325°` | `InvokeFlashWindow` cast flood, LUKS `ENC` vault badge, keywords, `VISUAL` mode. | `regular5` (Magenta) |
| `info` | Cyan `175°–205°` | URLs, functions/types, `ᛒ` Volvelle pivot rivet, wired `🜃` mode, `TERMINAL` mode. | `regular6` (Cyan) |

*(Foot's `bright1`–`bright6` are derived directly in `gen-themes.mjs` from `critical`, `ok`, `warn`, `notice`, `magic`, and `info` by shifting OKLCH lightness `+0.10` in dark mode or `-0.08` in light mode at identical hue.)*
