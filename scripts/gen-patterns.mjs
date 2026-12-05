#!/usr/bin/env node
// Generates brut's pattern tiles (Stage 10e) from skins/brut/tokens.json: for each scheme, each
// entry of `patterns` drawn in that scheme's colours into skins/brut/patterns/<scheme>/<name>.png.
// The QML tiles them (Image.Tile): no shaders, nothing drawn per frame.
//   node scripts/gen-patterns.mjs           write them
//   node scripts/gen-patterns.mjs --check   exit 1 if a committed file differs or is extra (static.sh)
// Kinds (sizes in px):
//   dots     a dot of radius r centred in each period×period tile
//   stripes  lines of `width` every `period`: angle 45 along x+y, −45 along x−y, 0 horizontal
//   checker  squares of `cell`, alternating fg and bg (a 2·cell tile)
//   bars     runs along x from widths [on, off, on, …] (one row); with `vertical` also <name>-v.png,
//            the same down y (one column), for a dashed edge's vertical sides
// Each pixel is 8×8 supersampled, fg composited over bg; fgAlpha and alpha scale fg's alpha.
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { encodePng } from "./lib/png.mjs";
import { parseColor, SCHEMES } from "../skins/brut/tokens.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SKIN = join(ROOT, "skins/brut");
const raw = JSON.parse(readFileSync(join(SKIN, "tokens.json"), "utf8"));
const SS = 8;

// Coverage function (x, y real, in px) → is fg here; and the tile's size.
function shape(p) {
  const mod = (a, n) => ((a % n) + n) % n;
  switch (p.kind) {
    case "dots": return { w: p.period, h: p.period, on: (x, y) => Math.hypot(mod(x, p.period) - p.period / 2, mod(y, p.period) - p.period / 2) <= p.r };
    case "stripes": {
      const t = p.angle === 45 ? (x, y) => x + y : p.angle === -45 ? (x, y) => x - y : (x, y) => y;
      return { w: p.period, h: p.period, on: (x, y) => mod(t(x, y), p.period) < p.width };
    }
    case "checker": return { w: 2 * p.cell, h: 2 * p.cell, on: (x, y) => (Math.floor(x / p.cell) + Math.floor(y / p.cell)) % 2 === 0 };
    case "bars": {
      const total = p.widths.reduce((a, b) => a + b, 0);
      const at = (u) => { let s = 0; for (let i = 0; i < p.widths.length; i++) { s += p.widths[i]; if (u < s) return i % 2 === 0; } return false; };
      return { w: total, h: 1, on: (x) => at(mod(x, total)) };
    }
    default: throw new Error(`pattern kind "${p.kind}" unknown`);
  }
}

function render(p, colors, vertical) {
  const fg = parseColor(colors[p.fg]), bg = parseColor(colors[p.bg]);
  if (!fg || !bg) throw new Error(`pattern colours ${p.fg}/${p.bg} missing`);
  const fa = (fg.a / 255) * (p.fgAlpha ?? 1) * (p.alpha ?? 1), ba = bg.a / 255;
  const sh = shape(p);
  const W = vertical ? sh.h : sh.w, H = vertical ? sh.w : sh.h;
  return encodePng(W, H, (x, y) => {
    let n = 0;
    for (let i = 0; i < SS; i++) for (let j = 0; j < SS; j++) {
      const u = (vertical ? y : x) + (i + 0.5) / SS, v = (vertical ? x : y) + (j + 0.5) / SS;
      if (sh.on(u, v)) n++;
    }
    const a = fa * (n / (SS * SS));                 // fg's share at this pixel
    const outA = a + ba * (1 - a);
    if (outA === 0) return [0, 0, 0, 0];
    const ch = (f, b) => Math.round((f * a + b * ba * (1 - a)) / outA);
    return [ch(fg.r, bg.r), ch(fg.g, bg.g), ch(fg.b, bg.b), Math.round(255 * outA)];
  });
}

// brut's panel shadow (changes.md §3): two layers, contact and ambient, each a box shadow
// (CSS: y offset, blur, alpha) in the shadow colour. A 9-slice image: the panel is the 2×2
// centre, R px around it on every side (R = the largest blur + offset), the offsets baked in;
// the host draws it R px larger than the panel (files.shadow). The blur is a gaussian of
// sigma = blur / 2 across each edge (the CSS rule), corners the product of both edges.
function erfc(x) {   // Abramowitz and Stegun 7.1.26, |error| < 1.5e-7
  const z = Math.abs(x), t = 1 / (1 + 0.3275911 * z);
  const y = t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429)))) * Math.exp(-z * z);
  return x >= 0 ? y : 2 - y;
}
export function shadowPng() {
  const layers = [raw.shadow.contact, raw.shadow.ambient];
  const R = Math.max(...layers.map((l) => l.blur + Math.abs(l.y)));
  const N = 2 * R + 2;
  const col = parseColor(raw.schemes.light.color.shadow);
  // Coverage along one axis at pixel centre p. The stretched 2 px core stands for a panel L
  // long: pixels before it are as they are, the core sits in the middle of the panel, pixels
  // after it are moved by L − 2. The layer's own panel is moved by `off`; its coverage is the
  // gaussian-blurred box, the product of its two edges.
  const L = 10000;
  const edge = (p, off, sigma) => {
    const q = p < R ? p : p < R + 2 ? R + L / 2 : p + L - 2;
    const lo = R + off, hi = R + L + off;
    if (sigma <= 0) return q >= lo && q < hi ? 1 : 0;
    const s = sigma * Math.SQRT2;
    return 0.5 * erfc((lo - q) / s) * 0.5 * erfc((q - hi) / s);
  };
  return encodePng(N, N, (x, y) => {
    let keep = 1;
    for (const l of layers) {
      const sg = l.blur / 2;
      const fx = edge(x + 0.5, 0, sg), fy = edge(y + 0.5, l.y, sg);
      keep *= 1 - l.alpha * fx * fy;
    }
    return [col.r, col.g, col.b, Math.round(255 * (1 - keep))];
  });
}

// Rounded variants (Stage 10e; tokens `rounded`): 9-slice images with the element's corners
// baked in, drawn by the QML with BorderImage (Round tile mode: whole tiles, so the pattern
// stays continuous into the far corner). Coverage is supersampled; outside the rounded shape
// the pixel is transparent.
//   edge-<pattern>-<radius>-<w>-<both|bottom>  a w px marker strip on the left; its left
//       corners follow the radius (both ends, or only the bottom one: under a cargo strip).
//       Height 2R + P (R = ceil(radius), P the pattern's vertical period); border R top and
//       bottom, none left and right (it is drawn exactly w wide).
//   fill-<pattern>-<radius>    a whole rounded area: (2R + P)², border R all round.
//   dash-<pattern>-<radius>    a 1 px dashed outline of a rounded rect (border.row wide): the
//       straight runs dashed with the pattern's widths, the corners solid arcs; (2R + D)².
function vperiod(p) {
  switch (p.kind) {
    case "dots": case "stripes": return p.period;
    case "checker": return 2 * p.cell;
    default: throw new Error(`no vertical period for ${p.kind}`);
  }
}
// Inside a rect [0, w) × [0, h) whose corners listed in `round` ("tl", "bl", "tr", "br") have
// radius r: true or false at (x, y).
function inside(x, y, w, h, r, round) {
  if (x < 0 || y < 0 || x >= w || y >= h) return false;
  const c = (cx, cy) => Math.hypot(x - cx, y - cy) <= r;
  if (round.includes("tl") && x < r && y < r) return c(r, r);
  if (round.includes("bl") && x < r && y > h - r) return c(r, h - r);
  if (round.includes("tr") && x > w - r && y < r) return c(w - r, r);
  if (round.includes("br") && x > w - r && y > h - r) return c(w - r, h - r);
  return true;
}
function masked(p, colors, W, H, r, round) {
  const fg = parseColor(colors[p.fg]), bg = parseColor(colors[p.bg]);
  const fa = (fg.a / 255) * (p.fgAlpha ?? 1) * (p.alpha ?? 1), ba = bg.a / 255;
  const sh = shape(p);
  return encodePng(W, H, (x, y) => {
    let on = 0, inn = 0;
    for (let i = 0; i < SS; i++) for (let j = 0; j < SS; j++) {
      const u = x + (i + 0.5) / SS, v = y + (j + 0.5) / SS;
      if (!inside(u, v, W, H, r, round)) continue;
      inn++;
      if (sh.on(u, v)) on++;
    }
    if (inn === 0) return [0, 0, 0, 0];
    const a = fa * (on / inn), cov = inn / (SS * SS);
    const outA = (a + ba * (1 - a));
    if (outA === 0) return [0, 0, 0, 0];
    const ch = (f, b) => Math.round((f * a + b * ba * (1 - a)) / outA);
    return [ch(fg.r, bg.r), ch(fg.g, bg.g), ch(fg.b, bg.b), Math.round(255 * outA * cov)];
  });
}
function dashed(p, colors, r, lineW) {
  const fg = parseColor(colors[p.fg]);
  const fa = (fg.a / 255) * (p.alpha ?? 1);
  const D = p.widths.reduce((a, b) => a + b, 0);
  const R = Math.max(Math.ceil(r), Math.ceil(lineW)), N = 2 * R + D;
  const dashOn = (t) => { const m = ((t % D) + D) % D; let s2 = 0; for (let i = 0; i < p.widths.length; i++) { s2 += p.widths[i]; if (m < s2) return i % 2 === 0; } return false; };
  return encodePng(N, N, (x, y) => {
    let on = 0;
    for (let i = 0; i < SS; i++) for (let j = 0; j < SS; j++) {
      const u = x + (i + 0.5) / SS, v = y + (j + 0.5) / SS;
      // in the outline: inside the outer shape, not inside the inner one (lineW in)
      if (!inside(u, v, N, N, r, ["tl", "bl", "tr", "br"])) continue;
      if (inside(u - lineW, v - lineW, N - 2 * lineW, N - 2 * lineW, Math.max(0, r - lineW), ["tl", "bl", "tr", "br"])) continue;
      const corner = (u < R || u > N - R) && (v < R || v > N - R);
      const along = v < lineW || v > N - lineW ? u - R : u < lineW || u > N - lineW ? v - R : 0;
      if (corner || dashOn(along)) on++;
    }
    return [fg.r, fg.g, fg.b, Math.round(255 * fa * (on / (SS * SS)))];
  });
}
function rounded(out, scheme, colors) {
  const rd = raw.rounded;
  const widths = [...new Set([raw.edge.expanded, raw.edge.compact])];
  for (const name of rd.edges.patterns) for (const rk of rd.edges.radii) for (const w of widths) {
    const p = raw.patterns[name], r = rd.radii[rk], R = Math.ceil(r), H = 2 * R + vperiod(p);
    out.set(`patterns/${scheme}/edge-${name}-${rk}-${w}-both.png`, masked(p, colors, w, H, r, ["tl", "bl"]));
    out.set(`patterns/${scheme}/edge-${name}-${rk}-${w}-bottom.png`, masked(p, colors, w, H, r, ["bl"]));
  }
  for (const name of rd.fills.patterns) for (const rk of rd.fills.radii) {
    const p = raw.patterns[name], r = rd.radii[rk], N = 2 * Math.ceil(r) + vperiod(p);
    out.set(`patterns/${scheme}/fill-${name}-${rk}.png`, masked(p, colors, N, N, r, ["tl", "bl", "tr", "br"]));
  }
  for (const name of rd.dashes.patterns) for (const rk of rd.dashes.radii)
    out.set(`patterns/${scheme}/dash-${name}-${rk}.png`, dashed(raw.patterns[name], colors, rd.radii[rk], raw.border.row));
}

export function all() {
  const out = new Map();   // relative path → bytes
  for (const s of SCHEMES) {
    const colors = raw.schemes[s].color;
    for (const [name, p] of Object.entries(raw.patterns)) {
      if (name === "about") continue;
      out.set(`patterns/${s}/${name}.png`, render(p, colors, false));
      if (p.kind === "bars" && p.vertical) out.set(`patterns/${s}/${name}-v.png`, render(p, colors, true));
    }
    rounded(out, s, colors);
  }
  out.set("shadow.png", shadowPng());
  return out;
}

// Run as a script only (a test imports shadowPng).
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const want = all();
  if (process.argv.includes("--check")) {
    const bad = [];
    for (const [rel, bytes] of want) {
      let have = null;
      try { have = readFileSync(join(SKIN, rel)); } catch { /* missing */ }
      if (!have || !have.equals(bytes)) bad.push(rel);
    }
    for (const s of SCHEMES) {
      const dir = join(SKIN, "patterns", s);
      if (existsSync(dir)) for (const f of readdirSync(dir)) if (!want.has(`patterns/${s}/${f}`)) bad.push(`patterns/${s}/${f} (not generated)`);
    }
    if (bad.length > 0) { console.log(`skins/brut patterns out of date: ${bad.slice(0, 4).join(", ")}: run node scripts/gen-patterns.mjs`); process.exit(1); }
    let bytes = 0; for (const b of want.values()) bytes += b.length;
    console.log(`brut patterns current (${want.size} files, ${bytes} bytes)`);
  } else {
    for (const [rel, bytes] of want) { mkdirSync(dirname(join(SKIN, rel)), { recursive: true }); writeFileSync(join(SKIN, rel), bytes); }
    console.log(`wrote ${want.size} files under skins/brut (patterns, shadow.png)`);
  }
}
