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
