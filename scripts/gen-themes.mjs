#!/usr/bin/env node
// Generates external theme files from skins/brut/tokens.json (via model/externalThemes.mjs)
// under session/config/ for qt6ct, swaylock, rofi, waybar, mango, and hypr (light and dark).
//   node scripts/gen-themes.mjs           write them
//   node scripts/gen-themes.mjs --check   exit 1 if a committed file differs or is extra (static.sh)
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { renderAll } from "../model/externalThemes.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const TOKENS_PATH = join(ROOT, "skins/brut/tokens.json");
const SESSION_CFG = join(ROOT, "session/config");

export function all(tokensPath = TOKENS_PATH) {
  const raw = JSON.parse(readFileSync(tokensPath, "utf8"));
  return renderAll(raw);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const want = all();
  if (process.argv.includes("--check")) {
    const bad = [];
    for (const [rel, text] of want) {
      let have = null;
      try { have = readFileSync(join(SESSION_CFG, rel), "utf8"); } catch { /* missing */ }
      if (have !== text) bad.push(rel);
    }
    const checkExtra = (dirRel, matchRe) => {
      const dir = join(SESSION_CFG, dirRel);
      if (!existsSync(dir)) return;
      for (const f of readdirSync(dir)) {
        const rel = `${dirRel}/${f}`;
        if (matchRe.test(f) && !want.has(rel)) bad.push(`${rel} (not generated)`);
      }
    };
    checkExtra("qt6ct/.config/qt6ct/colors", /^shellf-.*\.conf$/);
    checkExtra("qt6ct/.config/qt6ct/qss", /^shellf\.qss$/);
    checkExtra("swaylock/.config/swaylock", /^config(-.*)?$/);
    checkExtra("rofi/.config/rofi", /^colors(-.*)?\.rasi$/);
    checkExtra("waybar/.config/waybar", /^colors(-.*)?\.css$/);
    checkExtra("mango/.config/mango", /^colors(-.*)?\.conf$/);
    checkExtra("hypr/.config/hypr", /^colors(-.*)?\.lua$/);
    if (bad.length > 0) {
      console.log(`external themes out of date: ${bad.slice(0, 4).join(", ")}: run node scripts/gen-themes.mjs`);
      process.exit(1);
    }
    console.log(`external themes current (${want.size} files)`);
  } else {
    for (const [rel, text] of want) {
      const dst = join(SESSION_CFG, rel);
      mkdirSync(dirname(dst), { recursive: true });
      writeFileSync(dst, text, "utf8");
    }
    console.log(`wrote ${want.size} external theme files under session/config/`);
  }
}
