// brut's tokens loader and glyph parser (Stage 10e; skins/brut/tokens.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { check, resolve, schemeFor, parseGlyph, parseColor, glyphFor, glyphNote, pick, ROLES, SCHEMES } from "../../skins/brut/tokens.mjs";

const raw = JSON.parse(readFileSync(new URL("../../skins/brut/tokens.json", import.meta.url), "utf8"));
const copy = () => JSON.parse(JSON.stringify(raw));

test("the shipped tokens.json is usable: both schemes, every role, every group, six glyphs", () => {
  assert.deepEqual(check(raw), []);
  for (const s of SCHEMES) assert.equal(Object.keys(raw.schemes[s].color).length, ROLES.length);
  assert.ok(raw.glyphs.length >= 6);
  assert.ok(raw.bar.expanded > raw.bar.compact && raw.bar.compact > 0 && raw.bar.panelWidth > raw.bar.expanded);
  assert.ok(raw.radius.plate >= 0 && raw.radius.small >= 0);
  assert.ok(raw.edge.expanded > 0 && raw.edge.compact > 0 && raw.fill.subtle > 0 && raw.fill.subtle < 1);
  for (const s of SCHEMES) {
    assert.ok(parseColor(raw.schemes[s].color.barGround));
    assert.ok(parseColor(raw.schemes[s].color.powerButton));
    assert.ok(parseColor(raw.schemes[s].color.focusAccent));
  }
});

test("changes.md: information text is at least 10 px; only decoration (strip, rail) is smaller", () => {
  for (const [k, v] of Object.entries(raw.type.size)) if (!["strip", "rail"].includes(k)) assert.ok(v >= 10, `${k} ${v}`);
});

test("check: a missing role, a bad colour, an unknown role, a missing group; glyphs not a list (a bad glyph is fine)", () => {
  let t = copy(); delete t.schemes.dark.color.notice;
  assert.match(check(t).join("\n"), /schemes\.dark\.color\.notice: not a colour/);
  t = copy(); t.schemes.light.color.ink = "black";
  assert.match(check(t).join("\n"), /light\.color\.ink: not a colour/);
  t = copy(); t.schemes.light.color.extra = "#000000";
  assert.match(check(t).join("\n"), /extra: unknown role/);
  t = copy(); delete t.motion;
  assert.match(check(t).join("\n"), /motion missing/);
  t = copy(); t.glyphs[2] = "###/###";
  assert.deepEqual(check(t), []);                       // a bad glyph only costs its slot (glyphFor)
  t = copy(); t.glyphs = "#####";
  assert.match(check(t).join("\n"), /glyphs must be a list/);
  t = copy(); t.space = null;
  assert.match(check(t).join("\n"), /space missing or not an object/);
  t = copy(); t.motion = 42;
  assert.match(check(t).join("\n"), /motion missing or not an object/);
  t = copy(); delete t.type.displayFile;
  assert.match(check(t).join("\n"), /type\.displayFile missing/);
  t = copy(); t.panels.dock.bg = "missingRole";
  assert.match(check(t).join("\n"), /panels\.dock\.bg: unknown role missingRole/);
  assert.deepEqual(check(null), ["tokens.json is not a JSON object"]);
});

test("schemeFor and resolve: light by default, dark when asked, an unknown scheme reported", () => {
  assert.deepEqual(schemeFor(raw, "dark"), { scheme: "dark", note: "" });
  assert.equal(schemeFor(raw, "light").note, "");
  const u = schemeFor(raw, "sepia");
  assert.equal(u.scheme, "light"); assert.match(u.note, /no scheme "sepia"/);
  const l = resolve(raw, "light"), d = resolve(raw, "dark");
  assert.equal(l.color.bar, raw.schemes.light.color.bar);
  assert.equal(d.color.bar, raw.schemes.dark.color.bar);
  assert.equal(l.radius, raw.radius);
  assert.equal(l.glyphCells.length, raw.glyphs.length);
  const origLightBar = raw.schemes.light.color.bar;
  l.color.bar = "x"; assert.equal(raw.schemes.light.color.bar, origLightBar);   // a copy
});

test("parseColor: #RRGGBB and #AARRGGBB (Qt's order); anything else null", () => {
  assert.deepEqual(parseColor("#1F4BFF"), { r: 0x1f, g: 0x4b, b: 0xff, a: 255 });
  assert.deepEqual(parseColor("#47191715"), { a: 0x47, r: 0x19, g: 0x17, b: 0x15 });
  for (const bad of ["#fff", "red", "#12345", "", null, 3]) assert.equal(parseColor(bad), null);
});

test("parseGlyph: five rows of five; the placeholders' shapes come out row by row", () => {
  const r = parseGlyph("#####/#...#/#.#.#/#...#/#####");
  assert.equal(r.ok, true);
  assert.equal(r.cells.length, 25);
  assert.deepEqual(r.cells.slice(10, 15), [true, false, true, false, true]);
  assert.match(parseGlyph("#####/#...#/#.#.#/#...#").error, /4 rows/);
  assert.match(parseGlyph("####/#...#/#.#.#/#...#/#####").error, /row 1/);
  assert.match(parseGlyph("#####/#..x#/#.#.#/#...#/#####").error, /row 2/);
  assert.equal(parseGlyph(5).ok, false);
});

test("glyphFor / glyphNote: a slot without a usable glyph gets null and one reason", () => {
  const t = copy(); t.glyphs[1] = "bad";
  const cells = resolve(t, "light").glyphCells;
  assert.equal(glyphFor(cells, 1).length, 25);
  assert.equal(glyphFor(cells, 2), null);
  assert.equal(glyphFor(cells, 9), null);
  assert.match(glyphNote(t, 2), /malformed/);
  assert.match(glyphNote(t, 9), /no glyph for workspace 9/);
  assert.equal(glyphNote(t, 1), "");
});

test("pick: a per-width size or a plain number", () => {
  assert.equal(pick({ expanded: 24, compact: 20 }, true), 20);
  assert.equal(pick({ expanded: 24, compact: 20 }, false), 24);
  assert.equal(pick(12, true), 12);
});

test("skin.json and layout.json are valid, with no warnings, and repeat tokens.json exactly", async () => {
  const M = await import("../../presentation/common/skinmanifest.mjs");
  const read = (f) => JSON.parse(readFileSync(new URL(`../../skins/brut/${f}`, import.meta.url), "utf8"));
  const v = M.validateManifest(read("skin.json"), "brut");
  assert.equal(v.ok, true, v.errors.join("; "));
  assert.deepEqual(v.warnings, []);
  assert.equal(M.validateLayout(read("layout.json")).ok, true);
  const b = read("skin.json").bar;
  // The host reads these from the manifest; the views from tokens. They must agree.
  assert.deepEqual(b.thickness, { expanded: raw.bar.expanded, compact: raw.bar.compact });
  assert.equal(b.expansionWidth, raw.bar.panelWidth);
  assert.equal(b.motion.expandMs, raw.motion.grow.heightMs);
  assert.equal(b.motion.collapseMs, raw.motion.close.shrinkMs);
  assert.equal(b.motion.fadeMs, raw.motion.contentFadeIn.ms);
  assert.deepEqual(b.motion.expandCurve, raw.motion.grow.curve);
  assert.deepEqual(b.motion.collapseCurve, raw.motion.close.curve);
  assert.deepEqual(b.motion.lift, [raw.motion.lift.dx, raw.motion.lift.dy]);
  const m = raw.motion;
  assert.deepEqual(b.motion.crossfade, { rowOutMs: m.rowFadeOutMs, contentInDelayMs: m.contentFadeIn.delayMs, contentInMs: m.contentFadeIn.ms,
    contentOutMs: m.close.contentFadeOutMs, rowInDelayMs: m.close.rowFadeIn.delayMs, rowInMs: m.close.rowFadeIn.ms });
});

test("panels: every kind names existing colour roles; panelKind and powerButtons point at them", () => {
  for (const [k, pal] of Object.entries(raw.panels)) {
    if (k === "about") continue;
    for (const [part, role] of Object.entries(pal)) assert.ok(ROLES.includes(role), `${k}.${part}: ${role}`);
  }
  for (const kind of Object.values(raw.panelKind)) assert.ok(raw.panels[kind], kind);
  for (const [id, pair] of Object.entries(raw.powerButtons)) for (const role of pair) assert.ok(ROLES.includes(role), `${id}: ${role}`);
});

test("shadow.png: square, 2R + 2 with R the largest blur + offset, the panel's interior at both layers' combined alpha", async () => {
  const { shadowPng } = await import("../../scripts/gen-patterns.mjs");
  const png = shadowPng();
  const w = png.readUInt32BE(16), h = png.readUInt32BE(20);
  const R = Math.max(raw.shadow.contact.blur + Math.abs(raw.shadow.contact.y), raw.shadow.ambient.blur + Math.abs(raw.shadow.ambient.y));
  assert.equal(w, 2 * R + 2); assert.equal(h, w);
  const { inflateSync } = await import("node:zlib");
  let i = 8, idat = Buffer.alloc(0);
  while (i < png.length) { const l = png.readUInt32BE(i), t = png.toString("ascii", i + 4, i + 8); if (t === "IDAT") idat = Buffer.concat([idat, png.subarray(i + 8, i + 8 + l)]); i += 12 + l; }
  const raw8 = inflateSync(idat), alpha = (x, y) => raw8[y * (1 + 4 * w) + 1 + 4 * x + 3];
  const want = 1 - (1 - raw.shadow.contact.alpha) * (1 - raw.shadow.ambient.alpha);
  assert.ok(Math.abs(alpha(R, R) / 255 - want) < 0.01, `${alpha(R, R)}`);
  assert.ok(alpha(R, w - 1) < 4 && alpha(0, R) < 4 && alpha(R, 0) < 4);          // fades out at the border
  assert.ok(alpha(R, R + 6) > alpha(R, R - 6));                                       // offset down: more below than above
});

test("rounded radii follow the element radii and borders they sit in", () => {
  const r = raw.rounded.radii;
  assert.equal(r.plate, Math.max(0, raw.radius.plate - raw.border.plate));
  assert.equal(r.small, raw.radius.small);
  assert.equal(r.smallInner, Math.max(0, raw.radius.small - raw.border.row));
  assert.equal(r.plateOuter, raw.radius.plate);
});

test("popoverLines formats component detail rows cleanly", async () => {
  const { linesFor } = await import("../../skins/brut/popoverLines.mjs");
  assert.deepEqual(linesFor(null), []);
  assert.deepEqual(linesFor({ name: "wallpaper", state: "empty", label: "no wallpapers", detail: { dir: "/w" } }),
    [["", "no wallpapers in /w"]]);
  assert.deepEqual(linesFor({ name: "layout", state: "ok", label: "dwindle", detail: { layout: "dwindle" } }),
    [["ACTIVE", "dwindle"]]);
  assert.deepEqual(linesFor({ name: "battery", state: "discharging", label: "80%", detail: { upowerState: "Discharging", percent: 80, onAC: false, timeText: "2h", chargeLimit: 90, profile: "balanced" } }),
    [["STATE", "Discharging"], ["LEVEL", "80%"], ["TO EMPTY", "2h"], ["LIMIT", "90%"]]);
  assert.deepEqual(linesFor({ name: "battery", state: "discharging", label: "80%", detail: { upowerState: "Discharging", percent: 80, profile: "balanced", profileError: "ppd failed" } }),
    [["STATE", "Discharging"], ["LEVEL", "80%"], ["PROFILE", "ppd failed"]]);
  assert.deepEqual(linesFor({ name: "taskbar", state: "empty", label: "0", detail: { items: [] } }),
    [["", "no open windows"]]);
  assert.deepEqual(linesFor({ name: "taskbar", state: "ok", label: "2", detail: { items: [{}, {}] } }), []);
});
