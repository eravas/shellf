#!/usr/bin/env node
// Generates external theme files from presentation/ui/tokens.json (via model/externalThemes.mjs)
// for qt6ct, rofi, waybar, mango, hypr, and hyprlock (light and dark) into a stow tree.
// Since the repo split that tree is the dotfiles repo's stow/ (its sync-themes.sh calls this).
//   node scripts/gen-themes.mjs [STOW_DIR]           write them (default: the dotfiles repo
//                                                    around this submodule, ../stow)
//   node scripts/gen-themes.mjs --check [STOW_DIR]   exit 1 if a committed file differs or is extra
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { renderAll, THEME_TARGETS } from "../model/externalThemes.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const TOKENS_PATH = join(ROOT, "presentation/ui/tokens.json");
const posArgs = process.argv.slice(2).filter((a) => !a.startsWith("-"));
const SESSION_CFG = posArgs[0] ? posArgs[0] : join(ROOT, "../stow");

export function all(tokensPath = TOKENS_PATH) {
  const raw = JSON.parse(readFileSync(tokensPath, "utf8"));
  return renderAll(raw);
}

const real = (p) => { try { return realpathSync(p); } catch { return p; } };
if (process.argv[1] && real(process.argv[1]) === real(fileURLToPath(import.meta.url))) {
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
    for (const t of THEME_TARGETS) {
      for (const ex of t.extraDirs) {
        const dirRel = ex.subDir ? `${t.tool}/.config/${t.tool}/${ex.subDir}` : `${t.tool}/.config/${t.tool}`;
        checkExtra(dirRel, ex.match);
      }
    }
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
    console.log(`wrote ${want.size} external theme files under ${SESSION_CFG}`);
  }
}
