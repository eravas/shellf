# Colours from the wallpaper

`model/lib/gen-wallpaper-tokens.mjs` turns a picture into shellf's 21 semantic colours, for the dark
(Obsidian) and the light (Parchment) scheme. The maths is in `model/palette.mjs`, without Node or Qt,
so the tests and the terminal's bright colours use the same.

## Use

With `"palette": "wallpaper"` in config.json there is nothing to do: shellf runs it when the
wallpaper, `appearance.harmony` or the design changes. By hand:

```sh
shellf palette                                   # again, from the current wallpaper
shellf palette ~/pic.jpg                         # from another picture, until the wallpaper changes
shellf palette --show ~/pic.jpg                  # only look: swatches of both schemes
shellf palette --show ~/pic.jpg --harmony monochrome
```

To change the **design itself** rather than your session, run it in a checkout. It writes the colours
straight into `presentation/ui/tokens.json`:

```sh
node model/lib/gen-wallpaper-tokens.mjs ~/pic.jpg --write --tokens presentation/ui/tokens.json
scripts/refresh            # the copies other programs use
```

`--seed "#3A7D44" --bg "#1B2420"` works without a picture, so does `--monochrome`;
`--json` prints the result, `--help` lists the rest.

### A theme of your own for one picture

Put `<name>-tokens.json` beside `<name>.jpg` (or any other image type) and nothing is derived for that
picture: the file is used as it is. With `--save` you start from the derived colours:

```sh
shellf palette --save ~/.config/wallpapers/forest.jpg     # writes forest-tokens.json; never over one
```

```json
{ "schemes": {
    "light": { "color": { "accent": "#3D9221", "alt": "#A62B00" } },
    "dark":  { "color": { "accent": "#53DA29", "alt": "#CC3700" } } } }
```

- It is laid over the design's `tokens.json`. Whatever it leaves out, a colour or a whole scheme, is the
  **design's**, not the picture's. So name all 21 colours in both schemes, as `--save` does.
- Anything else in `tokens.json` may be in it too: sizes, patterns, opacities. A whole copy works.
- Contrast is yours to keep. Nothing is corrected.
- shellf follows the file while you edit it. A mistake (a misspelt role, a colour that is none) is
  named in the bar's theme status and by `shellf palette --show`; the colours stay as they were.
- `shellf palette --show <image> --auto` shows what the picture itself would give.
- It needs `"palette": "wallpaper"`, like the rest. `appearance.harmony` has no effect on it.

### Which file is written

An installed shellf's `tokens.json` belongs to root and is replaced by every update, so a session
can't keep its colours there. Yours is `~/.local/state/shellf/tokens.json`: the design with the
colours replaced, and a note of the picture, harmony, design and theme it came from. While it exists it is
*the* tokens file, for shellf and for everything that asks `shellf tokens`. `"palette": "tokens"`
removes it.

## What it does

1. **Reads the picture** at 96×96, with ImageMagick, ffmpeg or python-pillow, whichever works first.
2. **Finds its striking hues.** Pixels with real colour are sorted into 24 hue bins, and neighbours
   within 26° are merged. A hue ranks by its chroma first, then its area (more than 16% counts no
   extra), and how far it is from the background's. So a small lantern beats a large dull forest.
   Nothing is random: a picture always gives the same result.
3. **Picks the seeds**: the background's hue, the hero colour (the first hue), the next one at least
   55° away if there is one, the picture's own black and white (its darkest and brightest 4%), and
   the mood: how colourful the rest may be, 0.15 to 0.22 in chroma.
4. **Derives the roles** in three tiers, below.
5. **Solves contrast** (WCAG 2.1) by moving lightness only. Hue stays; chroma gives way where a screen
   can't show it. Text is checked against the hardest of `ground`, `surface` and `recess`.
   `accent` is at least 3:1 on `well`, where it marks the active workspace and selected rows.

It works in OKLab and OKLCH because there equal lightness looks equally light, and changing lightness
doesn't turn blue into purple. Neither is true of HSL.

## The 21 roles

### Tinted neutrals

Fixed lightness, a trace of the wallpaper's background hue. (In `monochrome` the picture's own black and
white move `well`, `ground`, `surface` and the inks a little.)

| | |
|---|---|
| `ground` | the canvas: terminal, editor, Codex backdrop |
| `surface` | tiles, panels, rofi, floating menus |
| `recess` | list rows, inactive tabs, the cursor line |
| `well`, `wellInk` | the dark inset: clock, open gauges, selection; and what is written on it |
| `ink` | text, at least 7:1 |
| `inkMuted` | secondary text, at least 4.5:1 |
| `inkGhost` | line numbers, disabled things; not for text that matters |
| `line`, `frame` | hairlines; window and panel borders |

### Free: from the picture

| | |
|---|---|
| `accent`, `accentInk` | the hero colour: focus, active borders, cursor, the notification count. The picture's most striking hue. Lightness is chosen per hue, where a screen shows it best; murky olive and mustard are moved to leaf green and gold |
| `alt`, `altInk` | the second colour, reserved for workspaces, the Codex ribbon and Neovim's file tree |

`appearance.harmony` decides where `alt` comes from:

| | |
|---|---|
| `wallpaper-pair` | the picture's second hue. If it has only one, as `equilateral` |
| `equilateral` | 120° from `accent`, on the side further from red and amber, or nearer the picture's second hue |
| `monochrome` | no colour: `accent`, `alt` and the neutrals are the picture's own black and white with a trace of its hue (in the light scheme `accent` is charcoal, to show on `well`). Only the locked roles below have colour. A grey picture gets this whatever is set |

### Locked: they mean something

The hue stays in its corridor, whatever the wallpaper. If the picture has a colour in there, that
one is used. If not, the usual hue is nudged by up to 9° (10° in monochrome) towards `accent` or the
hues a third of the wheel from it, so that they look like one family. Contrast is at least 4.5:1, for
`warn` in the light scheme 3.8:1, because a darker amber is brown.

| | Hue | Means | Terminal |
|---|---|---|---|
| `critical`, `criticalInk` | red, 345–25° | failed, dangerous, deleted | red |
| `ok` | green, 138–165° | healthy, added | green |
| `warn` | amber, 72–90°; light scheme 64–76° | low battery, offline, changed | yellow |
| `notice` | blue, 245–272° | worth knowing, not urgent; folders | blue |
| `magic` | purple, 295–325° | encrypted drives, keywords | magenta |
| `info` | cyan, 175–205° | links, functions and types | cyan |

`critical` also keeps 28° away from `accent`. If the picture's hero colour is red, the alarm moves and
the accent stays: to scarlet (28°) or crimson (345°), and beside a pure red to hazard orange (46°) or
magenta-crimson (332°).

The terminal's bright colours are the same hues, 0.10 lighter in dark and 0.08 darker in light
(`terminal.*.bright` in tokens.json). `black` is `well`, `white` is `ink`.

## Change it

| | in `model/palette.mjs` |
|---|---|
| corridors, lightness and least chroma of the state colours | `LOCKED_CORRIDORS` |
| the neutrals' lightness | `neutralL` in `buildScheme` |
| what counts as the hero colour | `salience` in `extractChromaticPeaks` |
| the accent's lightness per hue; olive and mustard | `accentTargetL`, `polishSurfaceFill` |
| where an alarm goes when the accent is red | `resolveCriticalHue` |
| a new harmony | `computeAltHue` and `HARMONIES`, and `config/parse.mjs` |

`tests/model/palette.test.mjs` then says whether the promises above still hold, on some seventy
made-up pictures in every harmony.
