// shellf tokens loader, glyph parser, pattern/fill resolvers, and shadow check.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  check, resolve, schemeFor, parseGlyph, parseColor, glyphFor, glyphNote, pick,
  resolveFill, resolvePattern, DEFAULT_TOKENS, ROLES, SCHEMES,
} from "../../presentation/ui/tokens.mjs";

const raw = JSON.parse(readFileSync(new URL("../../presentation/ui/tokens.json", import.meta.url), "utf8"));
const copy = () => JSON.parse(JSON.stringify(raw));

test("the shipped tokens.json and DEFAULT_TOKENS are valid: both schemes, every role, every group", () => {
  assert.deepEqual(check(raw), []);
  assert.deepEqual(check(DEFAULT_TOKENS), []);
  for (const s of SCHEMES) assert.equal(Object.keys(raw.schemes[s].color).length, ROLES.length);
  assert.ok(raw.glyphs.length >= 20);
  assert.equal(new Set(raw.glyphs).size, raw.glyphs.length);
  for (const g of raw.glyphs) assert.equal(parseGlyph(g).ok, true);
  assert.ok(raw.bar.expanded > raw.bar.compact && raw.bar.compact > 0 && raw.bar.panelWidth > raw.bar.expanded);
  assert.ok(raw.radius.plate >= 0 && raw.radius.small >= 0);
  assert.ok(raw.edge.expanded > 0 && raw.edge.compact > 0 && raw.fill.subtle > 0 && raw.fill.subtle < 1);
  for (const s of SCHEMES) {
    assert.ok(parseColor(raw.schemes[s].color.ground));
    assert.ok(parseColor(raw.schemes[s].color.surface));
    assert.ok(parseColor(raw.schemes[s].color.alt));
    assert.ok(parseColor(raw.schemes[s].color.well));
    assert.ok(parseColor(raw.schemes[s].color.accent));
  }
});

test("decor defaults are stripped (all patterns none, decorText empty)", () => {
  assert.equal(raw.decor.platePattern, "none");
  assert.equal(raw.decor.clockPattern, "none");
  assert.equal(raw.decor.workspacePattern, "none");
  assert.equal(raw.decor.dockPattern, "none");
  assert.equal(raw.decor.decorTilePattern, "none");
  assert.equal(raw.decor.decorText, "");
  assert.equal(raw.decor.lockBackdropPattern, "none");
  assert.equal(raw.decor.greeterBackdropPattern, "none");
  for (const v of Object.values(raw.decor.indicator)) assert.equal(v, "none");
});

test("information text is at least 10 px; only rail decor is smaller", () => {
  for (const [k, v] of Object.entries(raw.type.size)) if (k !== "rail") assert.ok(v >= 10, `${k} ${v}`);
});

test("check: catches missing/bad roles, missing groups, invalid patterns/decor/panels/powerButtons", () => {
  let t = copy(); delete t.schemes.dark.color.alt;
  assert.match(check(t).join("\n"), /schemes\.dark\.color\.alt: not a colour/);
  t = copy(); t.schemes.light.color.ink = "black";
  assert.match(check(t).join("\n"), /light\.color\.ink: not a colour/);
  t = copy(); t.schemes.light.color.extra = "#000000";
  assert.match(check(t).join("\n"), /extra: unknown role/);
  t = copy(); delete t.motion;
  assert.match(check(t).join("\n"), /motion missing/);
  t = copy(); t.glyphs[2] = "###/###";
  assert.deepEqual(check(t), []);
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
  t = copy(); t.pattern.bogus = { kind: "unknownKind" };
  assert.match(check(t).join("\n"), /pattern\.bogus: invalid kind/);
  t = copy(); t.decor.clockPattern = "nope";
  assert.match(check(t).join("\n"), /decor\.clockPattern: unknown pattern "nope"/);
  assert.deepEqual(check(null), ["tokens.json is not a JSON object"]);
});

test("schemeFor, resolve, resolveFill, resolvePattern", () => {
  assert.deepEqual(schemeFor(raw, "dark"), { scheme: "dark", note: "" });
  assert.equal(schemeFor(raw, "light").note, "");
  const u = schemeFor(raw, "sepia");
  assert.equal(u.scheme, "light"); assert.match(u.note, /no scheme "sepia"/);
  const l = resolve(raw, "light"), d = resolve(raw, "dark");
  assert.equal(l.color.ground, raw.schemes.light.color.ground);
  assert.equal(d.color.ground, raw.schemes.dark.color.ground);
  assert.equal(l.radius, raw.radius);
  assert.equal(l.glyphCells.length, raw.glyphs.length);
  const origLightGround = raw.schemes.light.color.ground;
  l.color.ground = "x"; assert.equal(raw.schemes.light.color.ground, origLightGround);

  assert.equal(resolveFill(l.color, "default"), l.color.surface);
  assert.equal(resolveFill(l.color, "alt"), l.color.alt);
  assert.equal(resolveFill(l.color, "inverted"), l.color.well);
  assert.equal(resolveFill(l.color, "#123456"), "#123456");
  assert.equal(resolveFill(l.color, "recess"), l.color.recess);
  assert.equal(resolveFill(l.color, "unknown", "recess"), l.color.recess);

  assert.deepEqual(resolvePattern(l.pattern, "none"), { kind: "none" });
  assert.equal(resolvePattern(l.pattern, "dots").kind, "dots");
  assert.equal(resolvePattern(l.pattern, { kind: "stripes", angle: 45 }).kind, "stripes");
  assert.deepEqual(resolvePattern(l.pattern, "missing"), { kind: "none" });
});

test("parseColor and parseGlyph", () => {
  assert.deepEqual(parseColor("#1F4BFF"), { r: 0x1f, g: 0x4b, b: 0xff, a: 255 });
  assert.deepEqual(parseColor("#47191715"), { a: 0x47, r: 0x19, g: 0x17, b: 0x15 });
  for (const bad of ["#fff", "red", "#12345", "", null, 3]) assert.equal(parseColor(bad), null);

  const r = parseGlyph("#####/#...#/#.#.#/#...#/#####");
  assert.equal(r.ok, true);
  assert.equal(r.cells.length, 25);
  assert.deepEqual(r.cells.slice(10, 15), [true, false, true, false, true]);
  assert.match(parseGlyph("#####/#...#/#.#.#/#...#").error, /4 rows/);
  assert.match(parseGlyph("####/#...#/#.#.#/#...#/#####").error, /row 1/);
  assert.match(parseGlyph("#####/#..x#/#.#.#/#...#/#####").error, /row 2/);
  assert.equal(parseGlyph(5).ok, false);
});

test("glyphFor / glyphNote / pick", () => {
  const t = copy(); t.glyphs[1] = "bad";
  const cells = resolve(t, "light").glyphCells;
  assert.equal(glyphFor(cells, 1).length, 25);
  assert.equal(glyphFor(cells, 2), null);
  assert.equal(glyphFor(cells, 21), null);
  assert.match(glyphNote(t, 2), /malformed/);
  assert.match(glyphNote(t, 21), /no glyph for workspace 21/);
  assert.equal(glyphNote(t, 1), "");
  assert.equal(pick({ expanded: 24, compact: 20 }, true), 20);
  assert.equal(pick({ expanded: 24, compact: 20 }, false), 24);
  assert.equal(pick(12, true), 12);
});

test("panels and powerButtons reference valid colour roles", () => {
  for (const [k, pal] of Object.entries(raw.panels)) {
    if (k === "about") continue;
    for (const [part, role] of Object.entries(pal)) assert.ok(ROLES.includes(role), `${k}.${part}: ${role}`);
  }
  for (const kind of Object.values(raw.panelKind)) assert.ok(raw.panels[kind], kind);
  for (const [id, pair] of Object.entries(raw.powerButtons)) for (const role of pair) assert.ok(ROLES.includes(role), `${id}: ${role}`);
});

test("shadow.png: square, 2R + 2 with R the largest blur + offset", async () => {
  const { png: genShadow } = await import("../../scripts/gen-shadow.mjs");
  const { bytes: png } = genShadow();
  const w = png.readUInt32BE(16), h = png.readUInt32BE(20);
  const R = Math.max(raw.shadow.contact.blur + Math.abs(raw.shadow.contact.y), raw.shadow.ambient.blur + Math.abs(raw.shadow.ambient.y));
  assert.equal(w, 2 * R + 2); assert.equal(h, w);
  const { inflateSync } = await import("node:zlib");
  let i = 8, idat = Buffer.alloc(0);
  while (i < png.length) { const l = png.readUInt32BE(i), t = png.toString("ascii", i + 4, i + 8); if (t === "IDAT") idat = Buffer.concat([idat, png.subarray(i + 8, i + 8 + l)]); i += 12 + l; }
  const raw8 = inflateSync(idat), alpha = (x, y) => raw8[y * (1 + 4 * w) + 1 + 4 * x + 3];
  const want = 1 - (1 - raw.shadow.contact.alpha) * (1 - raw.shadow.ambient.alpha);
  assert.ok(Math.abs(alpha(R, R) / 255 - want) < 0.01, `${alpha(R, R)}`);
  assert.ok(alpha(R, w - 1) < 4 && alpha(0, R) < 4 && alpha(R, 0) < 4);
  assert.ok(alpha(R, R + 6) > alpha(R, R - 6));
});

test("popoverLines formats component detail rows cleanly", async () => {
  const { linesFor } = await import("../../presentation/ui/popoverLines.mjs");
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
