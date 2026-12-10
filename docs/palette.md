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
shellf palette --show ~/pic.jpg --harmony triadic
```

To change the **design itself** rather than your session, run it in a checkout. It writes the colours
straight into `presentation/ui/tokens.json`:

```sh
node model/lib/gen-wallpaper-tokens.mjs ~/pic.jpg --write --tokens presentation/ui/tokens.json
scripts/refresh            # the copies other programs use
```

`--seed "#3A7D44" --bg "#1B2420"` works without a picture,
`--json` prints the result, `--help` lists the rest.

### Which file is written

An installed shellf's `tokens.json` belongs to root and is replaced by every update, so a session
can't keep its colours there. Yours is `~/.local/state/shellf/tokens.json`: the design with the
colours replaced, and a note of the picture, harmony and design it came from. While it exists it is
*the* tokens file, for shellf and for everything that asks `shellf tokens`. `"palette": "tokens"`
removes it.

## What it does

1. **Reads the picture** at 96×96, with ImageMagick, ffmpeg or python-pillow, whichever works first.
2. **Finds its colours**: k-means with 14 clusters in OKLab. Nothing is random, so a picture always
   gives the same result.
3. **Picks the seeds**: the background's hue (area-weighted mean), the hero colour, a second one at
   least 45° away if there is one, and the mood: the median chroma, kept within 0.09 to 0.21. A muted
   woodcut gives restrained colours, a loud picture livelier ones.
4. **Derives the roles** in three tiers, below.
5. **Solves contrast** (WCAG 2.1) by moving lightness only. Hue stays; chroma gives way where a screen
   can't show it. Text is checked against the hardest of `ground`, `surface` and `recess`.

It works in OKLab and OKLCH because there equal lightness looks equally light, and changing lightness
doesn't turn blue into purple. Neither is true of HSL.

## The 21 roles

### Tinted neutrals

Fixed lightness, a trace of the wallpaper's background hue.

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
| `accent`, `accentInk` | the hero colour: focus, active borders, cursor, the notification count. The most prominent by chroma, area and middling lightness. A grey picture gives vermilion |
| `alt`, `altInk` | its counterpoint, reserved for workspaces, the Codex ribbon and Neovim's file tree |

`appearance.harmony` decides where `alt` is on the wheel, seen from `accent`:

| | | |
|---|---|---|
| `split-comp` | 150° either way | the side nearer the picture's second colour, else the one further from red and purple |
| `complementary` | 180° | the strongest contrast |
| `triadic` | 120° | balanced |
| `analogous` | 35° | quiet, nearly one colour |

### Locked: they mean something

The hue stays in its corridor, whatever the wallpaper. If the picture has a colour in there, that
one is used. If not, the usual hue is nudged at most 8° towards the background's. All are at least
4.5:1.

| | Hue | Means | Terminal |
|---|---|---|---|
| `critical`, `criticalInk` | red, 345–25° | failed, dangerous, deleted | red |
| `ok` | green, 135–165° | healthy, added | green |
| `warn` | amber, 75–105° | low battery, offline, changed | yellow |
| `notice` | blue, 245–272° | worth knowing, not urgent; folders | blue |
| `magic` | purple, 295–325° | the launch flash, encrypted drives, keywords | magenta |
| `info` | cyan, 175–205° | links, functions and types | cyan |

The terminal's bright colours are the same hues, 0.10 lighter in dark and 0.08 darker in light
(`terminal.*.bright` in tokens.json). `black` is `well`, `white` is `ink`.

## Change it

| | in `model/palette.mjs` |
|---|---|
| corridors, lightness and least chroma of the state colours | `LOCKED_CORRIDORS` |
| the neutrals' lightness | `neutralL` in `buildScheme` |
| what counts as the hero colour | `score` in `deriveSeeds` |
| a new harmony | `computeAltHue` and `HARMONIES`, and `config/parse.mjs` |

`tests/model/palette.test.mjs` then says whether the promises above still hold, on some seventy
made-up pictures.
