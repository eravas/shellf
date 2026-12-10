// A palette from a wallpaper: tokens.json with its colour roles turned towards the picture's, the
// rest untouched. Pure (no Qt, no object spread).
//
// Each role keeps its own lightness, which is what makes the design readable, and takes its hue and
// strength from the picture: the neutrals a tint of its overall cast, accent its most vivid colour,
// magic, alt and info the next ones that differ. critical and ok keep their meaning (red, green).
// What is written on what is then checked, and the ink moved until it has the contrast it needs.
// Worked in OKLCH: lightness l 0..1, chroma c (0 grey, about 0.3 vivid), hue h in degrees.

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const toLinear = (v) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
const toGamma = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);
const channels = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

export function toLch(hex) {
  const [r, g, b] = channels(hex).map(toLinear);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return { l: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, c: Math.hypot(A, B), h: (Math.atan2(B, A) * 180 / Math.PI + 360) % 360 };
}
function linearRgb(lch) {
  const A = lch.c * Math.cos(lch.h * Math.PI / 180), B = lch.c * Math.sin(lch.h * Math.PI / 180);
  const l = Math.pow(lch.l + 0.3963377774 * A + 0.2158037573 * B, 3), m = Math.pow(lch.l - 0.1055613458 * A - 0.0638541728 * B, 3), s = Math.pow(lch.l - 0.0894841775 * A - 1.291485548 * B, 3);
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
}
// The nearest colour a screen can show: the same lightness and hue, as vivid as fits.
export function toHex(lch) {
  let c = lch.c;
  const fits = (rgb) => rgb.every((v) => v >= -0.0005 && v <= 1.0005);
  while (c > 0 && !fits(linearRgb({ l: lch.l, c, h: lch.h }))) c = c > 0.002 ? c - 0.002 : 0;
  return `#${linearRgb({ l: lch.l, c, h: lch.h }).map((v) => Math.round(toGamma(clamp(v, 0, 1)) * 255).toString(16).padStart(2, "0")).join("").toUpperCase()}`;
}
export function contrast(a, b) {
  const y = (hex) => { const [r, g, bl] = channels(hex).map(toLinear); return 0.2126 * r + 0.7152 * g + 0.0722 * bl; };
  const p = y(a), q = y(b);
  return (Math.max(p, q) + 0.05) / (Math.min(p, q) + 0.05);
}
const apart = (a, b) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };

const NEUTRAL = ["ground", "surface", "recess", "well", "wellInk", "ink", "inkMuted", "inkGhost", "line", "frame"];
const VIVID = 0.05;        // below this a colour is a grey with a cast
const CRITICAL_GAP = 40;   // the accent must not read as an alarm
const HUE_GAP = 45;        // how different magic, alt and info are from each other and the accent

// Hues for the roles, from the picture's colours (each standing for about the same share of it).
export function huesOf(colors, criticalHue, baseHues) {
  const all = colors.map(toLch);
  let x = 0, y = 0;
  for (const k of all) { x += k.c * Math.cos(k.h * Math.PI / 180); y += k.c * Math.sin(k.h * Math.PI / 180); }
  const cast = { h: (Math.atan2(y, x) * 180 / Math.PI + 360) % 360, c: all.length ? Math.hypot(x, y) / all.length : 0 };
  // Vivid, neither near black nor near white, and not a speck: colours like it count for it.
  const like = (k) => all.filter((o) => o.c >= VIVID && apart(o.h, k.h) < 25).length / all.length;
  const ranked = all.filter((k) => k.c >= VIVID).map((k) => ({ h: k.h, c: k.c, score: k.c * (1 - Math.abs(k.l - 0.62)) * (0.5 + Math.sqrt(like(k))) }))
    .sort((a, b) => b.score - a.score);
  if (ranked.length === 0) return { cast, accent: null, others: [] };   // a grey picture: keep the design's own hues
  let accent = ranked[0].h;
  if (apart(accent, criticalHue) < CRITICAL_GAP) {
    const up = (criticalHue + CRITICAL_GAP) % 360, down = (criticalHue - CRITICAL_GAP + 360) % 360;
    accent = apart(accent, up) <= apart(accent, down) ? up : down;
  }
  const others = [];
  const free = (h) => apart(h, accent) >= HUE_GAP && others.every((o) => apart(h, o) >= HUE_GAP) && apart(h, criticalHue) >= CRITICAL_GAP / 2;
  for (const k of ranked) if (others.length < baseHues.length && free(k.h)) others.push(k.h);
  // What the picture doesn't have comes from the design's own hue for it, else the nearest free one.
  for (const want of baseHues.slice(others.length)) {
    for (let d = 0; d <= 180; d += 5) {
      const h = [want + d, want - d].map((v) => (v + 720) % 360).find(free);
      if (h !== undefined) { others.push(h); break; }
      if (d === 180) others.push(want);
    }
  }
  return { cast, accent, others };
}

// Moves `ink` away from `on` in lightness until the two differ enough.
function readable(ink, grounds, ratio) {
  const ok = (hex) => grounds.every((g) => contrast(hex, g) >= ratio);
  if (ok(ink)) return ink;
  const k = toLch(ink);
  for (const step of contrast("#FFFFFF", grounds[0]) > contrast("#000000", grounds[0]) ? [0.01, -0.01] : [-0.01, 0.01]) {
    for (let l = k.l; l >= 0 && l <= 1; l += step) { const hex = toHex({ l, c: k.c, h: k.h }); if (ok(hex)) return hex; }
  }
  return contrast("#FFFFFF", grounds[0]) > contrast("#000000", grounds[0]) ? "#FFFFFF" : "#000000";
}

function schemeColors(base, colors) {
  const at = (r) => toLch(base[r]);
  const hues = huesOf(colors, at("critical").h, [at("magic").h, at("alt").h, at("info").h]);
  const out = Object.assign({}, base);
  const tint = clamp(hues.cast.c * 0.45, 0, 0.022);
  for (const r of NEUTRAL) { const k = at(r); out[r] = toHex({ l: k.l, c: Math.max(Math.min(k.c, 0.006), tint), h: tint > 0.004 ? hues.cast.h : k.h }); }
  if (hues.accent !== null) {
    const turn = { accent: hues.accent, magic: hues.others[0], alt: hues.others[1], info: hues.others[2] };
    for (const r of Object.keys(turn)) { const k = at(r); out[r] = toHex({ l: k.l, c: k.c, h: turn[r] }); }
  }
  const text = [out.ground, out.surface, out.recess];
  out.ink = readable(out.ink, text, 7);
  out.inkMuted = readable(out.inkMuted, text, 4.5);
  out.wellInk = readable(out.wellInk, [out.well], 7);
  for (const r of ["accent", "magic", "info", "ok", "critical"]) out[r] = readable(out[r], [out.surface], Math.min(3, contrast(base[r], base.surface)));
  for (const [ink, on] of [["accentInk", "accent"], ["altInk", "alt"], ["criticalInk", "critical"]]) {
    // As readable as the design has it, 4.5 at most.
    const need = Math.min(4.5, contrast(base[ink], base[on]));
    const best = contrast(out.ink, out[on]) > contrast(out.wellInk, out[on]) ? out.ink : out.wellInk;
    out[ink] = readable(contrast(base[ink], out[on]) >= need - 0.01 ? base[ink] : best, [out[on]], need - 0.01);
  }
  return out;
}

// raw: tokens.json, parsed. colors: "#rrggbb" list from the picture. made: what to note about it.
export function paletteTokens(raw, colors, made) {
  const list = (colors ?? []).map((c) => String(c)).map((c) => (c.length === 9 ? `#${c.slice(3)}` : c)).filter((c) => /^#[0-9a-fA-F]{6}$/.test(c));
  if (list.length === 0) return null;
  const out = JSON.parse(JSON.stringify(raw));
  for (const s of Object.keys(out.schemes)) out.schemes[s].color = schemeColors(out.schemes[s].color, list);
  out.generated = made;
  return out;
}

// A short fingerprint of the tokens a palette was made from: a new shellf's design makes a new one.
export function fingerprint(text) {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
  return h.toString(16);
}
export function isCurrent(text, made) {
  try { const g = JSON.parse(text).generated; return !!g && g.image === made.image && g.from === made.from; } catch (e) { return false; }
}
