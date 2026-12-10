// shellf's tokens (presentation/ui/tokens.json), pure: checked, resolved for one scheme,
// 5x5 workspace glyphs parsed, and fill/pattern specs resolved. No Qt; TokenLoader.qml reads
// the file (falling back to DEFAULT_TOKENS if broken) and the Tokens singleton serves the result.

export const SCHEMES = ["light", "dark"];
export const DEFAULT_SCHEME = "light";
export const GROUPS = [
  "opacity", "type", "radius", "border", "space", "bar", "edge", "fill", "shadow", "motion",
  "glyphs", "codes", "icon", "pattern", "decor", "panels", "panelKind", "powerButtons",
];
export const PATTERN_KINDS = ["none", "dots", "stripes", "checker", "dashed", "corners", "plusCorners"];
export const ROLES = [
  "ground", "surface", "recess", "well", "wellInk",
  "alt", "altInk",
  "ink", "inkMuted", "inkGhost",
  "line", "frame",
  "accent", "accentInk",
  "critical", "criticalInk",
  "ok", "warn", "notice", "magic", "info",
  "transparent",
];

const COLOR = /^#([0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isNum = (v) => typeof v === "number" && Number.isFinite(v);

// "#RRGGBB" or "#AARRGGBB" (Qt's order) -> { r, g, b, a } in 0..255, or null.
export function parseColor(s) {
  if (typeof s !== "string" || !COLOR.test(s)) return null;
  const h = s.slice(1);
  const n = (i) => parseInt(h.slice(i, i + 2), 16);
  return h.length === 6 ? { r: n(0), g: n(2), b: n(4), a: 255 } : { a: n(0), r: n(2), g: n(4), b: n(6) };
}

// A 5x5 glyph: five rows of five characters, "#" on, "." off, joined by "/".
export function parseGlyph(s) {
  if (typeof s !== "string") return { ok: false, error: "not a string" };
  const rows = s.split("/");
  if (rows.length !== 5) return { ok: false, error: `${rows.length} rows, not 5` };
  const cells = [];
  for (let i = 0; i < 5; i++) {
    if (!/^[#.]{5}$/.test(rows[i])) return { ok: false, error: `row ${i + 1} "${rows[i]}" is not five of # and .` };
    for (const ch of rows[i]) cells.push(ch === "#");
  }
  return { ok: true, cells };
}

export function check(raw) {
  const p = [];
  if (!isObj(raw)) return ["tokens.json is not a JSON object"];
  if (raw.version !== 1) p.push("version must be 1");
  if (!isObj(raw.schemes)) p.push("schemes missing");
  for (const s of SCHEMES) {
    const c = raw.schemes && raw.schemes[s] && raw.schemes[s].color;
    if (!isObj(c)) { p.push(`schemes.${s}.color missing`); continue; }
    for (const r of ROLES) if (parseColor(c[r]) === null) p.push(`schemes.${s}.color.${r}: not a colour (${JSON.stringify(c[r])})`);
    for (const k of Object.keys(c)) if (!ROLES.includes(k)) p.push(`schemes.${s}.color.${k}: unknown role`);
  }
  for (const g of GROUPS) {
    if (g === "glyphs") { if (!Array.isArray(raw[g])) p.push("glyphs must be a list"); }
    else if (!isObj(raw[g])) p.push(`${g} missing or not an object`);
  }
  if (isObj(raw.opacity)) {
    for (const ok of ["hover", "tint", "dither", "empty", "muted"]) {
      if (!isNum(raw.opacity[ok]) || raw.opacity[ok] < 0 || raw.opacity[ok] > 1) p.push(`opacity.${ok}: must be 0..1`);
    }
  }
  const fam = raw.type && raw.type.family;
  if (!isObj(fam) || !["ui", "mono", "display"].every((k) => typeof fam[k] === "string" && fam[k] !== "")) p.push("type.family needs ui, mono and display");
  if (!isObj(raw.type) || typeof raw.type.displayFile !== "string" || raw.type.displayFile === "") p.push("type.displayFile missing");
  if (isObj(raw.pattern)) {
    for (const [k, spec] of Object.entries(raw.pattern)) {
      if (!isObj(spec) || !PATTERN_KINDS.includes(spec.kind)) {
        p.push(`pattern.${k}: invalid kind`);
      } else if (spec.alpha !== undefined && (!isNum(spec.alpha) || spec.alpha < 0 || spec.alpha > 1)) {
        p.push(`pattern.${k}: alpha must be 0..1`);
      }
    }
  }
  if (isObj(raw.decor)) {
    const checkPatName = (where, val) => {
      if (typeof val !== "string" && !isObj(val)) p.push(`${where}: must be a pattern name or object`);
      else if (typeof val === "string" && isObj(raw.pattern) && !Object.prototype.hasOwnProperty.call(raw.pattern, val)) {
        p.push(`${where}: unknown pattern "${val}"`);
      }
    };
    for (const k of ["platePattern", "clockPattern", "workspacePattern", "dockPattern", "decorTilePattern", "greeterBackdropPattern"]) {
      if (raw.decor[k] !== undefined) checkPatName(`decor.${k}`, raw.decor[k]);
    }
    if (raw.decor.decorText !== undefined && typeof raw.decor.decorText !== "string") p.push("decor.decorText must be a string");
    if (isObj(raw.decor.indicator)) {
      for (const [ik, iv] of Object.entries(raw.decor.indicator)) checkPatName(`decor.indicator.${ik}`, iv);
    }
  }
  if (isObj(raw.bar)) {
    for (const bk of ["expanded", "compact", "horizontal", "horizontalCompact", "panelWidth"]) {
      if (!isNum(raw.bar[bk]) || raw.bar[bk] <= 0) p.push(`bar.${bk}: must be positive number`);
    }
  }
  if (isObj(raw.panels)) {
    for (const [k, pal] of Object.entries(raw.panels)) {
      if (k === "about") continue;
      if (!isObj(pal)) { p.push(`panels.${k} not an object`); continue; }
      for (const [part, role] of Object.entries(pal)) {
        if (!ROLES.includes(role)) p.push(`panels.${k}.${part}: unknown role ${role}`);
      }
    }
  }
  if (isObj(raw.powerButtons)) {
    for (const [id, pair] of Object.entries(raw.powerButtons)) {
      if (!Array.isArray(pair) || pair.length !== 2 || !pair.every((r) => ROLES.includes(r)))
        p.push(`powerButtons.${id}: invalid role pair`);
    }
  }
  return p;
}

export function schemeFor(raw, wanted) {
  if (SCHEMES.includes(wanted) && raw && raw.schemes && raw.schemes[wanted]) return { scheme: wanted, note: "" };
  return { scheme: DEFAULT_SCHEME, note: `tokens has no scheme "${wanted}"; using ${DEFAULT_SCHEME}` };
}

export function resolve(raw, scheme) {
  const out = { scheme, color: Object.assign({}, raw.schemes[scheme].color) };
  out.inverse = raw.schemes[scheme === "light" ? "dark" : "light"].color;   // a highlight: its surface under its ink
  for (const g of GROUPS) out[g] = raw[g];
  out.glyphCells = (raw.glyphs || []).map((g) => { const r = parseGlyph(g); return r.ok ? r.cells : null; });
  return out;
}

export function pick(v, compact) {
  return isObj(v) ? (compact ? v.compact : v.expanded) : v;
}

export function resolveFill(colors, fillSpec, fallbackRole = "surface") {
  if (!isObj(colors)) return "#00000000";
  const fb = colors[fallbackRole] ?? colors.surface ?? "#00000000";
  if (typeof fillSpec !== "string" || fillSpec === "" || fillSpec === "default") return fb;
  if (fillSpec === "alt") return colors.alt ?? fb;
  if (fillSpec === "inverted") return colors.well ?? fb;
  if (parseColor(fillSpec) !== null) return fillSpec;
  if (Object.prototype.hasOwnProperty.call(colors, fillSpec)) return colors[fillSpec];
  return fb;
}

export function resolvePattern(patterns, patternSpec) {
  const none = { kind: "none" };
  if (isObj(patternSpec)) {
    return PATTERN_KINDS.includes(patternSpec.kind) ? patternSpec : none;
  }
  if (typeof patternSpec !== "string" || patternSpec === "" || patternSpec === "none") return none;
  if (isObj(patterns) && isObj(patterns[patternSpec]) && PATTERN_KINDS.includes(patterns[patternSpec].kind)) {
    return patterns[patternSpec];
  }
  return none;
}

export function glyphFor(cellsList, n) {
  const c = Array.isArray(cellsList) ? cellsList[n - 1] : null;
  return Array.isArray(c) && c.length === 25 ? c : null;
}

export function glyphNote(raw, n) {
  const g = raw && Array.isArray(raw.glyphs) ? raw.glyphs[n - 1] : undefined;
  if (g === undefined) return `no glyph for workspace ${n}; drawing its number`;
  const r = parseGlyph(g);
  return r.ok ? "" : `glyph for workspace ${n} is malformed (${r.error}); drawing its number`;
}

// Built-in fallback used if presentation/ui/tokens.json is missing or invalid: a generated copy of
// it (scripts/gen-tokens.mjs), so a colour is only ever edited there.
export { DEFAULT_TOKENS } from "./defaultTokens.mjs";
