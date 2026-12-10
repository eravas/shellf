#!/usr/bin/env node
// Generates the config reference and the commented example from config/defaults.mjs (the
// values) and config/doc.mjs (the words), so neither can drift from the code:
//   node scripts/gen-config.mjs           write docs/config.md and dist/config.example.json
//   node scripts/gen-config.mjs --check   exit 1 if either file is out of date (static.sh)
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULTS } from "../config/defaults.mjs";
import { SECTIONS, KEYS } from "../config/doc.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = { reference: join(ROOT, "docs/config.md"), example: join(ROOT, "dist/config.example.json") };
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const json = (v) => JSON.stringify(v);

// Comment lines wrapped at ~92 columns.
function wrap(text, prefix, width = 92) {
  const out = [];
  let line = prefix;
  for (const w of text.split(/\s+/)) {
    if (line.length + w.length + 1 > width && line.trim() !== prefix.trim()) { out.push(line.trimEnd()); line = prefix; }
    line += (line.endsWith(" ") || line === "" ? "" : " ") + w;
  }
  out.push(line.trimEnd());
  return out;
}

function example() {
  const lines = [
    "// shellf configuration: ~/.config/shellf/config.json (or $SHELLF_CONFIG).",
    "// Every key is optional: delete what you don't change. Values here are the defaults.",
    "// JSON plus // comments. An invalid value falls back to its default and is reported in",
    "// the bar's config item; shellf reloads the file when it changes.",
    "// Generated from config/defaults.mjs and config/doc.mjs: node scripts/gen-config.mjs",
    "{",
  ];
  const sections = Object.keys(DEFAULTS);
  sections.forEach((s, si) => {
    const last = si === sections.length - 1;
    lines.push("", ...wrap(SECTIONS[s], "  // "));
    if (!isObj(DEFAULTS[s])) {
      const k = KEYS[s];
      lines.push(...wrap(`${k.text} Allowed: ${k.allowed}.`, "  // "));
      lines.push(`  ${json(s)}: ${json(DEFAULTS[s])}${last ? "" : ","}`);
      return;
    }
    lines.push(`  ${json(s)}: {`);
    const keys = Object.keys(DEFAULTS[s]);
    keys.forEach((k, ki) => {
      const d = KEYS[`${s}.${k}`];
      lines.push(...wrap(`${d.text} Allowed: ${d.allowed}.`, "    // "));
      lines.push(`    ${json(k)}: ${json(DEFAULTS[s][k])}${ki === keys.length - 1 ? "" : ","}`);
    });
    lines.push(`  }${last ? "" : ","}`);
  });
  lines.push("}", "");
  return lines.join("\n");
}

function reference() {
  const lines = [
    "# Configuration reference",
    "",
    "Generated from `config/defaults.mjs` (the defaults) and `config/doc.mjs` (the words) by",
    "`node scripts/gen-config.mjs`; `tests/static.sh` fails if this file is out of date. Don't",
    "edit it by hand.",
    "",
    "The file is `~/.config/shellf/config.json` (or `$SHELLF_CONFIG`): JSON, plus `//` comments.",
    "Every key is optional. A missing file means all defaults; an invalid value falls back to its",
    "default and is reported in the bar's config item (never a silent blank); an unknown key is",
    "reported and ignored. shellf reloads the file when it changes. A commented example with",
    "every key: `dist/config.example.json` (packaged as",
    "`/usr/share/doc/shellf/config.example.json`).",
    "",
  ];
  for (const s of Object.keys(DEFAULTS)) {
    lines.push(`## \`${s}\``, "", SECTIONS[s], "", "| Key | Default | Allowed | Meaning |", "|---|---|---|---|");
    const keys = isObj(DEFAULTS[s]) ? Object.keys(DEFAULTS[s]).map((k) => [`${s}.${k}`, DEFAULTS[s][k]]) : [[s, DEFAULTS[s]]];
    for (const [path, v] of keys) {
      const d = KEYS[path];
      lines.push(`| \`${path}\` | \`${json(v)}\` | ${d.allowed} | ${d.text.replace(/\|/g, "\\|")} |`);
    }
    lines.push("");
  }
  lines.push(
    "## Configuration flow (two layers)",
    "",
    "`shellf` splits behaviour and bar composition (`~/.config/shellf/config.json`) from visual styling (`presentation/ui/tokens.json`):",
    "",
    "- **Behaviour & tiles (`config.json`):** Read via `Config.qml` → `config/parse.mjs` (supports JSON + `//` line comments) and reloaded live on save. A parse error keeps the last good config; an invalid key falls back alone to `config/defaults.mjs` and reports its key on the bar's `config` tile.",
    "- **Visual tokens (`presentation/ui/tokens.json`, or `$SHELLF_TOKENS_PATH`):** Loaded by `presentation/ui/TokenLoader.qml` → `Tokens` singleton, checked by `presentation/ui/tokens.mjs` (falling back to built-in `DEFAULT_TOKENS` on error). Holds semantic light/dark color roles (`schemes.light|dark.color`), typography, spacing, auto-thickness defaults (`bar.expanded`: `96`, `bar.compact`: `56`, `bar.horizontal`: `44`, `bar.horizontalCompact`: `34`, `bar.panelWidth`: `268`), dynamic `Canvas` patterns (`none`, `dots`, `stripes`, `stripesReverse`, `horizontal`, `checker`, `dashed`, `corners`, `plusCorners`), and `decor` defaults (stripped by default: `\"none\"` patterns and empty `decorText`).",
    "- **Runtime theme sync:** Clicking the `theme` tile (or `shellf ipc call shellf theme toggle|light|dark|sync`) persists the scheme to `$XDG_STATE_HOME/shellf/theme.json` and regenerates external app theme files (`qt6ct`, `rofi`, `waybar`, `hyprlock`) directly from the active `tokens.json`.",
    "",
    "## Bar tiles (`bar.tiles`) & 4-edge layout",
    "",
    "Each entry in `bar.tiles` is either a tile type string or an object (`{ \"type\": ... }`), rendered in order along `bar.edge` (`\"left\"`, `\"right\"`, `\"top\"`, or `\"bottom\"`). Set `bar.thickness: 0` (the default) to use the orientation-appropriate token thickness automatically (`96`/`56` vertical, `44`/`34` horizontal).",
    "",
    "- **Tile types:** `clock`, `workspaces` (alias `workspace`), `windows` (alias `taskbar`), `storage`, `tray`, `notifications`, `layout`, `wallpaper`, `polkit`, `config`, the groups `battery`, `audio`, `display`, `network` and `system`, single rows `volume`, `microphone`, `brightness`, `bluetooth`, the buttons `power`, `theme`, and `decor` (alias `buffer`). Duplicate tiles are supported.",
    "- **Per-tile options:**",
    "  - Any tile: `fill` (`\"default\"` = surface, `\"alt\"`, `\"inverted\"` = well, one of the 19 colour roles such as `\"ground\"` or `\"recess\"`, or `#RRGGBB`/`#AARRGGBB`), `pattern` (pattern name or inline spec), `patternColor` (role or hex).",
    "  - Groups (`battery`, `audio` = volume and microphone, `display` = brightness, `network` = network and Bluetooth): `items` picks other rows, any ordered subset of `[\"battery\", \"volume\", \"microphone\", \"brightness\", \"network\", \"bluetooth\"]`. A group's header takes the colour of its strongest state.",
    "  - `system`: battery, the theme switcher and power menu; its header (or `shellf ipc call shellf invoke system toggle '{}'`) shows or hides CPU, memory and root disk use, which are read only while shown. With `items` it is a plain group instead.",
    "  - `decor` tile: `text` (label shown when large enough), `weight` (share of free bar space, default `1`), `minLength` (minimum px before extra space distribution, default `0`).",
    "- **Collapsible decor reflow:** `decor` tiles expand to fill free space along the bar and collapse first when a module expands in-bar (`layoutTiles()` / `expandTiles()` in `presentation/common/regions.mjs`). Non-decor tiles shift only after reachable `decor` tiles have collapsed cleanly.",
    "",
    "Example horizontal top bar with custom tiles:",
    "",
    "```jsonc",
    "{",
    "  \"bar\": {",
    "    \"edge\": \"top\",",
    "    \"thickness\": 0,",
    "    \"tiles\": [",
    "      \"clock\",",
    "      { \"type\": \"decor\", \"text\": \"BRT/CRG-02\", \"pattern\": \"plusCorners\", \"fill\": \"ground\", \"weight\": 1 },",
    "      \"workspaces\",",
    "      { \"type\": \"decor\", \"weight\": 1 },",
    "      { \"type\": \"system\", \"items\": [\"battery\", \"volume\", \"network\"] },",
    "      \"power\",",
    "      \"theme\"",
    "    ]",
    "  }",
    "}",
    "```",
    "",
    "## Step-by-step setup & examples",
    "",
    "1. **Create `~/.config/shellf/config.json`:** copy the commented example (from the package or repo) or start with a minimal file containing only the keys you want to override:",
    "",
    "```sh",
    "mkdir -p ~/.config/shellf",
    "# Full commented defaults (packaged install):",
    "cp /usr/share/doc/shellf/config.example.json ~/.config/shellf/config.json",
    "# Or from a source checkout:",
    "cp dist/config.example.json ~/.config/shellf/config.json",
    "```",
    "",
    "2. **Edit & reload live:** save changes to `bar.edge`, `bar.thickness` (`0` = token auto-size), `bar.compact`, `bar.tiles`, or `appearance.scheme`. `shellf` watches `config.json` and applies valid keys immediately without a restart.",
    "3. **Verify configuration state:** unknown keys, type errors, or range errors trigger the bar's `config` tile and leave the remaining valid keys active. Inspect the active config and any warnings anytime with:",
    "",
    "```sh",
    "shellf ipc call shellf dump | jq .config",
    "```",
    "",
    "4. **Customize colours, patterns, and decor defaults (`tokens.json`):** copy `presentation/ui/tokens.json` (or `/usr/share/shellf/presentation/ui/tokens.json` if packaged) and point `$SHELLF_TOKENS_PATH` at your copy (for example in `~/.config/environment.d/10-shellf.conf`), then sync external app themes (`qt6ct`, `rofi`, `waybar`, `hyprlock`):",
    "",
    "```sh",
    "cp presentation/ui/tokens.json ~/.config/shellf/tokens.json",
    "# In ~/.config/environment.d/10-shellf.conf:",
    "# SHELLF_TOKENS_PATH=$HOME/.config/shellf/tokens.json",
    "shellf ipc call shellf theme sync",
    "```",
    "",
    "### Vertical right-edge example (`~/.config/shellf/config.json`)",
    "",
    "Minimal override placing the bar on the right edge with two weighted `decor` buffers (one carrying `BRT/CRG-02` and `plusCorners`), a duplicate `clock` tile, and a focused 2-row `system` group:",
    "",
    "```jsonc",
    "{",
    "  \"appearance\": { \"scheme\": \"dark\" },",
    "  \"bar\": {",
    "    \"edge\": \"right\",",
    "    \"thickness\": 0,",
    "    \"tiles\": [",
    "      \"clock\",",
    "      \"workspaces\",",
    "      { \"type\": \"decor\", \"text\": \"BRT/CRG-02\", \"pattern\": \"plusCorners\", \"fill\": \"ground\", \"weight\": 2, \"minLength\": 60 },",
    "      \"notifications\",",
    "      { \"type\": \"decor\", \"weight\": 1 },",
    "      { \"type\": \"system\", \"items\": [\"battery\", \"volume\"] },",
    "      \"power\",",
    "      \"theme\"",
    "    ]",
    "  }",
    "}",
    "```",
    "",
    "### Horizontal top-bar example (`~/.config/shellf/config.json`)",
    "",
    "Auto-sized `44` px top bar (`34` px when compact) with windows + workspaces on the left, collapsible spacer in the middle, and quick status controls on the right:",
    "",
    "```jsonc",
    "{",
    "  \"bar\": {",
    "    \"edge\": \"top\",",
    "    \"thickness\": 0,",
    "    \"tiles\": [",
    "      \"clock\",",
    "      \"workspaces\",",
    "      \"windows\",",
    "      { \"type\": \"decor\", \"weight\": 1 },",
    "      \"tray\",",
    "      \"notifications\",",
    "      { \"type\": \"system\", \"items\": [\"battery\", \"volume\", \"microphone\", \"network\", \"bluetooth\"] },",
    "      \"power\",",
    "      \"theme\"",
    "    ]",
    "  }",
    "}",
    "```",
    "",
    "### Enabling default patterns/decor globally (`~/.config/shellf/tokens.json` excerpt)",
    "",
    "```jsonc",
    "{",
    "  \"decor\": {",
    "    \"platePattern\": \"dots\",",
    "    \"clockPattern\": \"corners\",",
    "    \"workspacePattern\": \"stripes\",",
    "    \"dockPattern\": \"plusCorners\",",
    "    \"decorTilePattern\": \"plusCorners\",",
    "    \"decorText\": \"BRT/CRG-02\"",
    "  }",
    "}",
    "```",
    ""
  );
  return lines.join("\n");
}

const want = { reference: reference(), example: example() };
if (process.argv.includes("--check")) {
  const stale = Object.keys(OUT).filter((k) => { try { return readFileSync(OUT[k], "utf8") !== want[k]; } catch { return true; } });
  if (stale.length) { console.log(`out of date: ${stale.map((k) => OUT[k].slice(ROOT.length + 1)).join(", ")} (run node scripts/gen-config.mjs)`); process.exit(1); }
  console.log("up to date");
} else {
  for (const k of Object.keys(OUT)) writeFileSync(OUT[k], want[k]);
  console.log(`wrote ${Object.values(OUT).map((p) => p.slice(ROOT.length + 1)).join(", ")}`);
}
