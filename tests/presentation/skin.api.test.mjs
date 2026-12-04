import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { validateManifest, validateLayout, resolveChain, chainNotices, barGeometry, motionPlan, COMPONENTS, DEFAULT_LAYOUT, DEFAULT_MOTION, WINDOWS, HOSTED } from "../../presentation/common/skinmanifest.mjs";
import { stack, order } from "../../presentation/common/regions.mjs";
import { direction } from "../../presentation/common/transitions.mjs";

const ROOT = new URL("../../", import.meta.url).pathname;
const json = (p) => JSON.parse(readFileSync(join(ROOT, p), "utf8"));
const good = { name: "x", version: 1, provides: ["bar"], files: { item: "Item.qml" } };
const m = (o) => Object.assign({}, good, o);

test("manifest: a minimal one is filled in", () => {
  const r = validateManifest(good, "x");
  assert.equal(r.ok, true, r.errors.join("; "));
  assert.deepEqual(r.manifest.modules, []);
  assert.equal(r.manifest.qml, ".");
  assert.equal(r.manifest.fallback, "");
  assert.deepEqual(r.manifest.bar, { thickness: { expanded: null, compact: null }, ground: "self",
    expansion: "popover", expansionWidth: 360, motion: DEFAULT_MOTION });   // expansion, motion: Stage 10c
});

test("manifest: each kind of error is reported", () => {
  const bad = (o, re, dir = "x") => {
    const r = validateManifest(o, dir);
    assert.equal(r.ok, false);
    assert.ok(r.errors.some((e) => re.test(e)), `${re} not in ${JSON.stringify(r.errors)}`);
  };
  bad(null, /JSON object/);
  bad(m({ version: 2 }), /version must be 1/);
  bad(m({ name: "y" }), /does not match its directory/);
  bad(m({ name: "Bad Name" }), /name must be/);
  bad(m({ provides: [] }), /non-empty/);
  bad(m({ provides: ["bar", "dock"] }), /unknown surface "dock"/);
  bad(m({ provides: ["bar", "lock"] }), /files.lock is missing/);
  bad(m({ requires: { qmlModules: ["QtQuick3D; rm -rf"] } }), /QML module names/);
  bad(m({ requires: { qmlModules: ["Qt\nimport X"] } }), /QML module names/);
  bad(m({ requires: { other: 1 } }), /requires: unknown key/);
  bad(m({ fallback: "x" }), /names the skin itself/);
  bad(m({ qml: "/abs/path" }), /relative directory/);
  bad(m({ files: { item: "../Item.qml" } }), /files.item must be a .qml file name/);
  bad(m({ files: { item: "Item.qml", items: { nosuch: "A.qml" } } }), /unknown component "nosuch"/);
  bad(m({ bar: { thickness: { compact: 2 } } }), /compact must be an integer/);
  bad(m({ bar: { ground: "background" } }), /needs provides background/);
  bad(m({ colour: "red" }), /unknown key "colour"/);
});

test("manifest: switcher is a warning, not an error; versions and dotted modules are accepted", () => {
  const r = validateManifest(m({ provides: ["bar", "switcher"], requires: { qmlModules: ["QtQuick 2.15", "QtQuick3D.Helpers"] } }), "x");
  assert.equal(r.ok, true, r.errors.join("; "));
  assert.deepEqual(r.warnings, ["provides switcher, which has no host yet (ignored)"]);
  assert.deepEqual(r.manifest.modules, ["QtQuick 2.15", "QtQuick3D.Helpers"]);
});

test("manifest: the four windows (Stage 10d): provided with their files, hosted; a missing file is an error", () => {
  assert.deepEqual(WINDOWS, ["polkit", "storageUnlock", "launcher", "notificationPopups"]);
  for (const w of WINDOWS) assert.ok(HOSTED.includes(w), w);
  const files = { item: "Item.qml", polkit: "P.qml", storageUnlock: "S.qml", launcher: "L.qml", notificationPopups: "N.qml", groupFrame: "G.qml" };
  const r = validateManifest(m({ provides: ["bar", ...WINDOWS], files }), "x");
  assert.equal(r.ok, true, r.errors.join("; "));
  assert.deepEqual(r.manifest.provides, ["bar", ...WINDOWS]);
  assert.equal(r.manifest.files.launcher, "L.qml");
  for (const w of WINDOWS) {
    const f = Object.assign({}, files);
    delete f[w];
    const e = validateManifest(m({ provides: ["bar", w], files: f }), "x");
    assert.equal(e.ok, false, w);
    assert.ok(e.errors.includes(`provides ${w} but files.${w} is missing`), JSON.stringify(e.errors));
  }
  // A file without `provides` is allowed (not used), as for lock; a bad name is still an error.
  assert.equal(validateManifest(m({ files: { item: "Item.qml", polkit: "P.qml" } }), "x").ok, true);
  assert.equal(validateManifest(m({ files: { item: "Item.qml", launcher: "../L.qml" } }), "x").ok, false);
  assert.equal(validateManifest(m({ provides: ["bar", "dialog"] }), "x").ok, false);
});

test("layout: valid groups; unknown or repeated components and groups are errors", () => {
  const ok = validateLayout({ groups: [{ name: "top", components: ["clock"] }, { name: "bottom", components: ["power"] }], gap: 4 });
  assert.equal(ok.ok, true, ok.errors.join("; "));
  assert.equal(ok.layout.gap, 4);
  assert.equal(ok.layout.padding, null);
  const err = (o, re) => { const r = validateLayout(o); assert.equal(r.ok, false); assert.ok(r.errors.some((e) => re.test(e)), JSON.stringify(r.errors)); };
  err({ groups: [{ name: "top", components: ["clock", "dock"] }] }, /unknown component "dock"/);
  err({ groups: [{ name: "top", components: ["clock"] }, { name: "bottom", components: ["clock"] }] }, /"clock" listed twice/);
  err({ groups: [{ name: "side", components: [] }] }, /must be one of/);
  err({ groups: [{ name: "top", components: [] }, { name: "top", components: [] }] }, /group "top" listed twice/);
  err({ groups: [] }, /non-empty/);
  err({ groups: [{ name: "top", components: [] }], gap: -1 }, /gap must be/);
});

test("shipped skins: plain's manifest and layout are valid; its layout is today's bar", () => {
  const pm = validateManifest(json("skins/plain/skin.json"), "plain");
  assert.equal(pm.ok, true, pm.errors.join("; "));
  assert.deepEqual(pm.manifest.provides, ["bar", "lock", ...WINDOWS]);   // the four windows: Stage 10d
  const pl = validateLayout(json("skins/plain/layout.json"));
  assert.equal(pl.ok, true, pl.errors.join("; "));
  assert.deepEqual(order(pl.layout), COMPONENTS);
  assert.deepEqual(order(DEFAULT_LAYOUT), COMPONENTS);
  // Plain's QML is where it always was; every declared file exists.
  const dir = join(ROOT, "skins/plain", pm.manifest.qml);
  for (const f of [pm.manifest.files.item, pm.manifest.files.popover, pm.manifest.files.lock, pm.manifest.files.data, ...Object.values(pm.manifest.files.items),
    ...WINDOWS.map((w) => pm.manifest.files[w])])
    assert.ok(existsSync(join(dir, f)), f);
});

test("test skins: scene-stub is valid; each broken variant fails the way it should", () => {
  const base = join(ROOT, "tests/skins");
  for (const d of readdirSync(base).filter((x) => existsSync(join(base, x, "skin.json")))) {
    const r = validateManifest(json(`tests/skins/${d}/skin.json`), d);
    if (d === "bad-manifest") assert.equal(r.ok, false);
    else assert.equal(r.ok, true, `${d}: ${r.errors.join("; ")}`);
    if (existsSync(join(base, d, "layout.json"))) assert.equal(validateLayout(json(`tests/skins/${d}/layout.json`)).ok, true, d);
  }
});

test("chain: falls back step by step, ends at plain, then debug; cycles end", () => {
  const skins = { a: { ok: false, reason: "missing module X", fallback: "b" }, b: { ok: false, reason: "broken", fallback: "" },
    plain: { ok: true }, loop1: { ok: false, reason: "r", fallback: "loop2" }, loop2: { ok: false, reason: "r", fallback: "loop1" } };
  const probe = (n) => skins[n] ?? { ok: false, reason: `no skin named "${n}"` };
  let c = resolveChain("a", probe);
  assert.equal(c.active, "plain");
  assert.deepEqual(c.steps.map((s) => s.skin), ["a", "b", "plain"]);
  assert.deepEqual(chainNotices(c), ['skin "a": missing module X; using b', 'skin "b": broken; using plain']);
  assert.deepEqual(resolveChain("plain", probe), { active: "plain", steps: [{ skin: "plain", ok: true, reason: "" }] });
  assert.equal(resolveChain("nosuch", probe).active, "plain");
  c = resolveChain("loop1", probe);
  assert.deepEqual(c.steps.map((s) => s.skin), ["loop1", "loop2", "plain"]);
  const noPlain = (n) => n === "plain" ? { ok: false, reason: "tokens unusable" } : probe(n);
  c = resolveChain("a", noPlain);
  assert.equal(c.active, "debug");
  assert.equal(chainNotices(c).at(-1), 'skin "plain": tokens unusable; using debug');
});

test("bar geometry: skin over config; compact defaults to expanded", () => {
  assert.deepEqual(barGeometry(56, null), { expanded: 56, compact: 56, ground: "self",
    source: { expanded: "config bar.thickness", compact: "none declared (= expanded)" } });
  const man = validateManifest(m({ provides: ["bar", "background"], files: { item: "I.qml", background: "B.qml" },
    bar: { thickness: { expanded: 60, compact: 24 }, ground: "background" } }), "x").manifest;
  const g = barGeometry(56, man);
  assert.equal(g.expanded, 60); assert.equal(g.compact, 24); assert.equal(g.ground, "background");
  assert.equal(g.source.expanded, "skin x");
  const half = validateManifest(m({ bar: { thickness: { compact: 30 } } }), "x").manifest;
  assert.deepEqual([barGeometry(56, half).expanded, barGeometry(56, half).compact], [56, 30]);
});

test("stack: the Column's rules (hidden and empty take no room or gap); top, middle, bottom", () => {
  const lay = { groups: [{ name: "top", components: ["clock", "notifications", "launcher"] }, { name: "middle", components: ["workspace"] },
    { name: "bottom", components: ["power", "config"] }] };
  const items = { clock: { length: 40 }, notifications: { length: 30, hidden: true }, launcher: { length: 20 }, workspace: { length: 50 },
    power: { length: 30 }, config: { length: 0 } };
  const r = stack(lay, items, { length: 700, thickness: 56, padding: 8, gap: 10 });
  assert.deepEqual(r.clock, { x: 0, y: 8, width: 56, height: 40, group: "top" });
  assert.equal(r.notifications.height, 0);
  assert.equal(r.launcher.y, 58);                 // 8 + 40 + 10: the hidden one added nothing
  assert.equal(r.workspace.y, 325);               // (700 − 50) / 2
  assert.equal(r.power.y, 700 - 8 - 30);          // config (length 0) takes no room
  assert.equal(r.config.height, 0);
  assert.deepEqual(Object.keys(stack({ groups: [] }, {}, { length: 1, thickness: 1, padding: 0, gap: 0 })), []);
});

test("direction: shortest way round, ties clockwise; 1→2→6→1 of 6", () => {
  assert.deepEqual(direction(1, 2, 6), { direction: "clockwise", steps: 1 });
  assert.deepEqual(direction(2, 6, 6), { direction: "counterclockwise", steps: 2 });
  assert.deepEqual(direction(6, 1, 6), { direction: "clockwise", steps: 1 });
  assert.deepEqual(direction(1, 4, 6), { direction: "clockwise", steps: 3 });     // tie
  assert.deepEqual(direction(4, 1, 6), { direction: "clockwise", steps: 3 });     // tie
  assert.deepEqual(direction(3, 1, 9), { direction: "counterclockwise", steps: 2 });
  assert.deepEqual(direction(2, 2, 6), { direction: "none", steps: 0 });
  assert.deepEqual(direction(null, 2, 6), { direction: "none", steps: 0 });
});

// ---- Stage 10c: in-bar expansion and motion tokens
test("manifest: bar.expansion, expansionWidth and motion tokens, checked", () => {
  const m = (bar) => validateManifest({ name: "x", version: 1, provides: ["bar"], files: { item: "I.qml" }, bar }, "x");
  const ok = m({ expansion: "inBar", expansionWidth: 400, motion: { expandMs: 220, easing: "outBack" } });
  assert.equal(ok.ok, true, ok.errors.join("; "));
  assert.deepEqual([ok.manifest.bar.expansion, ok.manifest.bar.expansionWidth], ["inBar", 400]);
  assert.deepEqual(ok.manifest.bar.motion, { expandMs: 220, collapseMs: 140, fadeMs: 90, easing: "outBack", expandCurve: null, collapseCurve: null, lift: null, crossfade: null });
  for (const [bar, re] of [[{ expansion: "inbar" }, /bar.expansion must be/], [{ expansionWidth: 50 }, /expansionWidth/],
    [{ expansionWidth: 400.5 }, /expansionWidth/], [{ motion: [] }, /bar.motion must be an object/], [{ motion: { speed: 1 } }, /unknown key "speed"/],
    [{ motion: { expandMs: -1 } }, /expandMs must be/], [{ motion: { collapseMs: 5000 } }, /collapseMs must be/], [{ motion: { easing: "bounce" } }, /easing must be one of/]])
    assert.match(m(bar).errors.join("; "), re, JSON.stringify(bar));
});

test("motionPlan: full moves with the tokens, reduced only fades, none is instant", () => {
  const t = { expandMs: 200, collapseMs: 120, fadeMs: 80, easing: "outCubic" };
  assert.deepEqual(motionPlan("full", t, "expand"), { geometryMs: 200, fadeMs: 0, easing: "outCubic", curve: null, crossfade: null });
  assert.deepEqual(motionPlan("full", t, "collapse"), { geometryMs: 120, fadeMs: 0, easing: "outCubic", curve: null, crossfade: null });
  assert.deepEqual(motionPlan("reduced", t, "expand"), { geometryMs: 0, fadeMs: 80, easing: "linear", curve: null, crossfade: null });
  assert.deepEqual(motionPlan("none", t, "collapse"), { geometryMs: 0, fadeMs: 0, easing: "linear", curve: null, crossfade: null });
  assert.deepEqual(motionPlan("full", null, "expand"), { geometryMs: DEFAULT_MOTION.expandMs, fadeMs: 0, easing: DEFAULT_MOTION.easing, curve: null, crossfade: null });
});

test("motion curves (Stage 10e): a cubic-bezier per direction replaces the easing; reduced and none ignore it", () => {
  const t = { expandMs: 260, collapseMs: 170, fadeMs: 120, easing: "outCubic", expandCurve: [0.2, 0, 0, 1], collapseCurve: [0.4, 0, 1, 1] };
  assert.deepEqual(motionPlan("full", t, "expand").curve, [0.2, 0, 0, 1]);
  assert.deepEqual(motionPlan("full", t, "collapse").curve, [0.4, 0, 1, 1]);
  assert.equal(motionPlan("reduced", t, "expand").curve, null);
  const base = { name: "x", version: 1, provides: ["bar"], requires: { qmlModules: ["QtQuick"] }, files: { item: "I.qml" } };
  const m = (motion) => validateManifest(Object.assign({}, base, { bar: { expansion: "inBar", motion } }), "x");
  assert.deepEqual(m({ expandCurve: [0.2, 0, 0, 1] }).manifest.bar.motion.expandCurve, [0.2, 0, 0, 1]);
  assert.equal(m({ expandCurve: [0.2, 0, 0, 1] }).manifest.bar.motion.collapseCurve, null);
  for (const bad of [[0.2, 0, 0], [1.5, 0, 0, 1], [0, 0, -0.1, 1], "ease", [0, "a", 0, 1]]) assert.match(m({ collapseCurve: bad }).errors.join(), /collapseCurve must be/, JSON.stringify(bad));
});

test("files.shadow and motion.lift (Stage 10e): a relative .png and [dx, dy] within ±16", () => {
  const base = { name: "x", version: 1, provides: ["bar"], requires: { qmlModules: ["QtQuick"] }, files: { item: "I.qml" } };
  const m = (files, motion) => validateManifest(Object.assign({}, base, { files: Object.assign({ item: "I.qml" }, files), bar: { expansion: "inBar", motion } }), "x");
  assert.equal(m({ shadow: "shadow.png" }, {}).ok, true);
  assert.equal(m({ shadow: "img/shadow.png" }, {}).ok, true);
  for (const bad of ["../x.png", "/abs.png", "shadow.svg", 3]) assert.match(m({ shadow: bad }, {}).errors.join(), /files.shadow must be/, String(bad));
  assert.deepEqual(m({}, { lift: [2, -3] }).manifest.bar.motion.lift, [2, -3]);
  assert.equal(m({}, {}).manifest.bar.motion.lift, null);
  for (const bad of [[2], [20, 0], [1.5, 0], "up"]) assert.match(m({}, { lift: bad }).errors.join(), /lift must be/, JSON.stringify(bad));
});

test("motion crossfade (Stage 10e): all six timings or an error; full motion carries it, reduced and none don't", () => {
  const cf = { rowOutMs: 60, contentInDelayMs: 190, contentInMs: 120, contentOutMs: 60, rowInDelayMs: 120, rowInMs: 90 };
  const base = { name: "x", version: 1, provides: ["bar"], requires: { qmlModules: ["QtQuick"] }, files: { item: "I.qml" } };
  const m = (motion) => validateManifest(Object.assign({}, base, { bar: { expansion: "inBar", motion } }), "x");
  assert.deepEqual(m({ crossfade: cf }).manifest.bar.motion.crossfade, cf);
  for (const bad of [{ rowOutMs: 60 }, Object.assign({}, cf, { rowInMs: -1 }), Object.assign({}, cf, { extra: 1 }), 60]) assert.match(m({ crossfade: bad }).errors.join(), /crossfade must have/);
  const t = { expandMs: 260, collapseMs: 170, fadeMs: 120, easing: "outCubic", crossfade: cf };
  assert.deepEqual(motionPlan("full", t, "expand").crossfade, cf);
  assert.equal(motionPlan("reduced", t, "expand").crossfade, null);
  assert.equal(motionPlan("none", t, "collapse").crossfade, null);
});
