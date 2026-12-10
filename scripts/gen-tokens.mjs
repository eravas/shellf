#!/usr/bin/env node
// Writes presentation/ui/defaultTokens.mjs, the built-in fallback, from presentation/ui/tokens.json
// (the one place where tokens are edited).
//   node scripts/gen-tokens.mjs [--check]
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const UI = join(dirname(fileURLToPath(import.meta.url)), "../presentation/ui");
const OUT = join(UI, "defaultTokens.mjs");
const raw = JSON.parse(readFileSync(join(UI, "tokens.json"), "utf8"));
const want = `// Generated from tokens.json by scripts/gen-tokens.mjs: don't edit.\nexport const DEFAULT_TOKENS = ${JSON.stringify(raw, null, 1)};\n`;
if (process.argv.includes("--check")) {
  let have = "";
  try { have = readFileSync(OUT, "utf8"); } catch { /* missing */ }
  if (have !== want) { console.log("defaultTokens.mjs is out of date: run node scripts/gen-tokens.mjs"); process.exit(1); }
  console.log("defaultTokens.mjs current");
} else {
  writeFileSync(OUT, want);
  console.log("wrote presentation/ui/defaultTokens.mjs");
}
