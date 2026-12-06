#!/usr/bin/env node
// Token lint for brut (Stage 10e): every visual value lives in skins/brut/tokens.json, so
// brut's QML may not write one. Fails on, in skins/brut/**/*.qml:
//   - colour literals: "#…" strings, CSS colour names, Qt.rgba/hsla/hsva/color/lighter/darker/tint
//   - numbers other than 0 and 1 (sizes, durations, opacities, layout arithmetic with literals)
//   - curve literals: Easing.*
//   - font family strings: font.family set to a string, or a string naming a font
// "transparent" is allowed (no colour). A line is exempt only with a comment that says why:
//   // token-lint: allow (reason)
// Import and pragma lines are skipped. Usage:
//   node tests/scripts/brut-tokens.mjs [dir]    exit 0 clean, 1 findings (listed), 2 setup error
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const NAMES = ["black", "white", "red", "green", "blue", "yellow", "orange", "magenta", "cyan", "gray", "grey", "pink", "purple",
  "brown", "navy", "teal", "lime", "olive", "maroon", "silver", "gold", "violet", "indigo", "crimson", "coral", "salmon",
  "lightgray", "lightgrey", "darkgray", "darkgrey", "darkred", "darkblue", "darkgreen", "firebrick", "steelblue", "darkslategray", "tomato", "aqua", "fuchsia", "ivory"];
const ALLOW = /\/\/\s*token-lint:\s*allow\s*\(([^)]*\S[^)]*)\)/;

// Splits a line into code, string literals (", ', `), and trailing // comment.
// Template strings' ${…} parts count as code. Multi-line strings aren't used in QML here.
export function split(line) {
  const code = [], strings = [];
  let i = 0, cur = "", comment = "";
  while (i < line.length) {
    const ch = line[i];
    if (ch === "/" && line[i + 1] === "/") { comment = line.slice(i); break; }
    if (ch === '"' || ch === "'" || ch === "`") {
      code.push(cur); cur = "";
      let s = "", j = i + 1;
      while (j < line.length && line[j] !== ch) {
        if (line[j] === "\\") { s += line[j + 1] ?? ""; j += 2; continue; }
        if (ch === "`" && line[j] === "$" && line[j + 1] === "{") {
          let depth = 1, k = j + 2, expr = "";
          while (k < line.length && depth > 0) { if (line[k] === "{") depth++; if (line[k] === "}") depth--; if (depth > 0) expr += line[k]; k++; }
          code.push(expr); j = k; continue;
        }
        s += line[j]; j++;
      }
      strings.push(s);
      i = j + 1;
      continue;
    }
    cur += ch; i++;
  }
  code.push(cur);
  return { code: code.join(" "), strings, comment };
}

// One file's text → [{ line, rule, text }].
export function lint(text) {
  const out = [];
  text.split("\n").forEach((line, n) => {
    const t = line.trim();
    if (t === "" || t.startsWith("//") || /^import\s/.test(t) || /^pragma\s/.test(t)) return;
    const { code, strings, comment } = split(line);
    if (ALLOW.test(comment)) return;
    const hit = (rule) => out.push({ line: n + 1, rule, text: t });
    const rawCode = comment ? line.slice(0, line.length - comment.length) : line;
    let fontHit = false;
    for (const s of strings) {
      if (/#[0-9a-fA-F]{3,12}\b/.test(s)) hit("colour literal");
      else if (NAMES.includes(s.toLowerCase())) hit("colour name");
      if (!fontHit && /plex|germania|serif|sans|monospace|courier|helvetica|arial/i.test(s)) { fontHit = true; hit("font family string"); }
    }
    if (/\bQt\.(rgba|hsla|hsva|color|lighter|darker|tint|alpha)\s*\(/.test(code)) hit("colour function");
    if (/\bEasing\.[A-Za-z]/.test(code)) hit("curve literal");
    if (!fontHit && /\bfont\.family\s*[:=]\s*["'`]|\bfont\s*\{[^}]*\bfamily\s*:\s*["'`]/.test(rawCode)) hit("font family string");
    for (const m of code.matchAll(/(?<![\w.$])(0[xX][0-9a-fA-F]+|(?:\d+\.\d+|\.\d+|\d+)(?:[eE][+-]?\d+)?)(?![\w.])/g)) {
      const v = Number(m[1]);
      if (v !== 0 && v !== 1) { hit(`number ${m[1]}`); break; }
    }
  });
  return out;
}

function qmlFiles(dir) {
  const out = [];
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) out.push(...qmlFiles(p));
    else if (f.endsWith(".qml")) out.push(p);
  }
  return out.sort();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = join(fileURLToPath(import.meta.url), "../../..");
  const dir = process.argv[2] ?? join(root, "skins/brut");
  let files;
  try { files = qmlFiles(dir); } catch (e) { console.log(`brut token lint: ${e.message}`); process.exit(2); }
  if (files.length === 0) { console.log(`brut token lint: no QML under ${dir}`); process.exit(2); }
  let n = 0, allowed = 0;
  for (const f of files) {
    const text = readFileSync(f, "utf8");
    allowed += text.split("\n").filter((l) => ALLOW.test(l)).length;
    for (const h of lint(text)) { n++; console.log(`${relative(root, f)}:${h.line}: ${h.rule}: ${h.text}`); }
  }
  if (n > 0) { console.log(`brut token lint: ${n} finding(s) in ${files.length} files`); process.exit(1); }
  console.log(`brut token lint: ${files.length} files clean (${allowed} lines allowed by comment)`);
}
