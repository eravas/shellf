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
    "# Settings",
    "",
    "<!-- Written by scripts/refresh from config/defaults.mjs and config/doc.mjs. Edit those. -->",
    "",
    "`~/.config/shellf/config.json`: JSON, and `//` comments are fine. Every key is optional; write down",
    "only what you change. It is read again when you save.",
    "",
    "Mistakes are safe. A value that isn't allowed falls back to its default and is named on the bar, as",
    "is a key that doesn't exist. A file that doesn't parse leaves the last good one in force.",
    "",
    "[`config.example.json`](../dist/config.example.json) has every key with its default and a comment.",
    "How things *look* is not here but in `presentation/ui/tokens.json`.",
    "",
    "**Contents:** " + ["`bar.tiles`](#tiles)"].map((x) => "[" + x).concat(Object.keys(DEFAULTS).map((k) => `[\`${k}\`](#${k.toLowerCase()})`)).join(" · "),
    "",
    "## Tiles",
    "",
    "`bar.tiles` is the list of what is on the bar, in order. An entry is a name, or an object with",
    "options. Anything can be left out, repeated or moved.",
    "",
    "| Tile | Shows | Click |",
    "|---|---|---|",
    "| `clock` | time and date | the Codex |",
    "| `workspaces` | the workspaces in use | a slot: go there; elsewhere: all of them, and the window layout |",
    "| `windows` | open windows | a window: go there; middle: close it; right: all of them, large |",
    "| `system` | battery, light/dark, power; CPU, memory and disk when its header is clicked | each its own |",
    "| `network` | network and Bluetooth | the astrolabe, the volvelle |",
    "| `audio` | volume and microphone | mute; right: the mixer; wheel: the level |",
    "| `display` | brightness | wheel: the level |",
    "| `battery`, `volume`, `microphone`, `brightness`, `bluetooth`, `power`, `theme` | one of the above on its own | the same |",
    "| `notifications` | how many, or do not disturb; only while there are any | the history |",
    "| `tray` | icons of background apps | all of them, to click |",
    "| `storage` | removable drives (if `storage.enabled`) | mount, open, unlock, remove |",
    "| `config`, `polkit` | only when there is something to say | what it is |",
    "| `decor` | a spacer with an ornament: takes the free room | – |",
    "",
    "Options:",
    "",
    "| Option | On | Meaning |",
    "|---|---|---|",
    "| `items` | `system`, `network`, `audio`, `display`, `battery` | the rows in it, in order: any of `battery`, `volume`, `microphone`, `brightness`, `network`, `bluetooth` |",
    "| `weight`, `minLength` | `decor` | its share of the free room (default 1); the least it keeps, in px (0) |",
    "| `text` | `decor` | a label instead of the ornament, shown if it fits; `\"\"` leaves it empty |",
    "| `fill` | any | `default`, `alt`, `inverted`, a colour role from tokens.json, or `#RRGGBB` |",
    "| `pattern`, `patternColor` | any | a pattern from tokens.json (`dots`, `stripes`, `checker`, `corners`…), and its colour |",
    "",
    "```jsonc",
    '"bar": {',
    '  "edge": "top",',
    '  "tiles": ["clock", "workspaces", "decor", { "type": "system", "items": ["battery", "volume"] }, "power"]',
    "}",
    "```",
    "",
    "When the bar is too short, spacers go first, then the tiles in `bar.condenseOrder` shrink, then the",
    "whole bar goes compact.",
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
