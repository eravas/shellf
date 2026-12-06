// brut's tokens (skins/brut/tokens.json), pure: checked, resolved for one scheme, and the 5×5
// workspace glyphs parsed. No Qt; Brut.qml (the skin's data object) reads the file and the
// Tokens singleton serves the result to every view. Node-tested (tests/skins/brut.test.mjs).

export const SCHEMES = ["light", "dark"];
export const DEFAULT_SCHEME = "light";
// Groups every scheme-independent consumer reads; a file missing one is unusable.
export const GROUPS = ["type", "radius", "border", "space", "bar", "edge", "fill", "shadow", "motion", "glyphs", "codes", "icon", "patterns",
  "panels", "panelKind", "powerButtons", "rounded"];
// Colour roles brut's QML uses. Each scheme must define every one (the lint keeps QML to these).
export const ROLES = [
  "bar", "barGround", "barBorder", "plate", "plateHover", "plateRecess", "plateBorder", "divider",
  "ink", "inkBody", "inkMuted", "inkGhost", "strip", "stripInk", "stripIdx",
  "clock", "clockInk", "clockStrip", "clockStripInk", "clockStripIdx", "clockDivider", "clockAccent",
  "dock", "dockStrip", "dockRow", "dockRowHover", "dockInk", "dockDivider", "dockOff", "dockOffInk",
  "rowWarning", "rowCritical", "rowMuted", "rowMutedEdge", "mutedTag", "mutedTagInk", "mutedTagBorder",
  "rowUnavailable", "rowUnavailableInk", "rowUnavailableDash", "rowError", "errorTag", "errorTagInk", "levelFill",
  "notice", "noticeInk", "warning", "warningInk", "critical", "criticalInk", "criticalBorder", "edgeLine",
  "workspace", "workspaceBorder", "workspaceStripInk",
  "slotCurrent", "slotCurrentInk", "slotCurrentMark", "slotOccupied", "slotOccupiedInk", "slotPip", "slotBorder",
  "slotEmpty", "slotEmptyInk", "slotEmptyDash", "slotUrgent", "slotUrgentInk", "slotUrgentHatch", "slotUrgentMark",
  "storageRow", "storageEncrypted", "storageEdge", "storageEdgeLine", "count", "countInk",
  "powerButton", "powerInk", "powerBorder", "panel", "panelInk", "panelSub", "panelItem", "panelItemBorder",
  "railMark", "railTick", "railText",
  "controlFill", "controlMuted", "controlMarker", "controlTrack", "deviceRow", "deviceBorder", "deviceActive", "deviceInk",
  "focusAccent", "today", "todayInk", "lockGround", "lockMark", "shadow", "transparent",
];

const COLOR = /^#([0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

// "#RRGGBB" or "#AARRGGBB" (Qt's order) → { r, g, b, a } in 0..255, or null.
export function parseColor(s) {
  if (typeof s !== "string" || !COLOR.test(s)) return null;
  const h = s.slice(1);
  const n = (i) => parseInt(h.slice(i, i + 2), 16);
  return h.length === 6 ? { r: n(0), g: n(2), b: n(4), a: 255 } : { a: n(0), r: n(2), g: n(4), b: n(6) };
}

// A 5×5 glyph: five rows of five characters, "#" on, "." off, joined by "/".
// → { ok: true, cells: [25 booleans, row by row] } or { ok: false, error }.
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

// The raw file → a list of problems ([] when usable). Every scheme defines every role as a
// colour; every group is there; glyphs is a list (each glyph is checked where it's drawn).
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
  const fam = raw.type && raw.type.family;
  if (!isObj(fam) || !["ui", "mono", "display"].every((k) => typeof fam[k] === "string" && fam[k] !== "")) p.push("type.family needs ui, mono and display");
  if (!isObj(raw.type) || typeof raw.type.displayFile !== "string" || raw.type.displayFile === "") p.push("type.displayFile missing");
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

// The scheme to use: the requested one if the file has it, else light (reported).
export function schemeFor(raw, wanted) {
  if (SCHEMES.includes(wanted) && raw && raw.schemes && raw.schemes[wanted]) return { scheme: wanted, note: "" };
  return { scheme: DEFAULT_SCHEME, note: `brut has no scheme "${wanted}"; using ${DEFAULT_SCHEME}` };
}

// One object for the views: the scheme's colours as `color`, every other group as is.
export function resolve(raw, scheme) {
  const out = { scheme, color: Object.assign({}, raw.schemes[scheme].color) };
  for (const g of GROUPS) out[g] = raw[g];
  out.glyphCells = (raw.glyphs || []).map((g) => { const r = parseGlyph(g); return r.ok ? r.cells : null; });
  return out;
}

// A size that may differ by bar width ({ expanded, compact }) or not (a number).
export function pick(v, compact) {
  return isObj(v) ? (compact ? v.compact : v.expanded) : v;
}

// The glyph for workspace slot n (1-based) → cells, or null (the view draws the number;
// glyphNote says why, once).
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
