import { test } from "node:test";
import assert from "node:assert/strict";
import { layoutTiles, expandTiles, lerpRect, onEdge } from "../../presentation/common/regions.mjs";
import { normalizeTiles } from "../../config/tiles.mjs";

const o = { length: 720, thickness: 96, padding: 4, gap: 4 };

const repFor = (tiles, lengths, hiddenIds = []) => {
  const m = {};
  for (const t of tiles) {
    if (t.decor) continue;
    const h = hiddenIds.includes(t.id);
    m[t.id] = { hidden: h, length: lengths[t.id] ?? lengths[t.type] ?? 40 };
  }
  return m;
};

test("layoutTiles allocates free space to single decor tile without double gaps", () => {
  const tiles = normalizeTiles(["clock", "decor", "system", "power", "theme"]);
  const r = layoutTiles(tiles, repFor(tiles, { clock: 100, system: 180, power: 26, theme: 26 }), o);
  assert.equal(r.t0.y, 4);
  assert.equal(r.t0.height, 100);
  assert.equal(r.t1.decor, true);
  assert.equal(r.t1.hidden, false);
  // clock ends at 104, gap 4 -> decor starts at 108; decor ends 4px before system
  assert.equal(r.t1.y, 108);
  assert.equal(r.t2.y - (r.t1.y + r.t1.height), 4);
  assert.equal(r.t4.y + r.t4.height, 720 - 4);
});

test("layoutTiles weights multiple decor tiles and respects minLength", () => {
  const tiles = normalizeTiles([
    "clock",
    { type: "decor", weight: 1, minLength: 60 },
    "workspaces",
    { type: "decor", weight: 3 },
    "power",
  ]);
  const r = layoutTiles(tiles, repFor(tiles, { clock: 100, workspaces: 80, power: 40 }), o);
  assert.ok(r.t1.alloc >= 60);
  assert.ok(r.t3.alloc > r.t1.alloc);
  assert.equal(r.t4.y + r.t4.height, 716);
});

test("expandTiles collapses single decor tile completely before shifting non-decor tiles", () => {
  const tiles = normalizeTiles(["clock", "decor", "config", "system", "power"]);
  const base = layoutTiles(tiles, repFor(tiles, { clock: 100, config: 30, system: 120, power: 30 }), o);
  const availDecor = base.t1.alloc;
  assert.ok(availDecor > 200);

  // Small expansion on config: absorbed entirely by decor above it; clock and system stay still!
  const eSmall = expandTiles(tiles, base, "t2", { x: 4, width: 268, height: 150 }, o);
  assert.equal(eSmall.rects.t0.y, base.t0.y);
  assert.equal(eSmall.rects.t3.y, base.t3.y);
  assert.equal(eSmall.rects.t4.y, base.t4.y);
  assert.equal(eSmall.rects.t1.alloc, availDecor - 120);
  assert.equal(eSmall.panel.y + eSmall.panel.height, base.t2.y + base.t2.height);

  // Large expansion on system (> availDecor + config): exhausts all decor first, then shifts non-decor tiles!
  const eBig = expandTiles(tiles, base, "t3", { x: 4, width: 268, height: 600 }, o);
  assert.equal(eBig.rects.t1.alloc, 0);
  assert.equal(eBig.rects.t1.height, 0);
  assert.equal(eBig.rects.t1.hidden, true);
  assert.ok(eBig.rects.t0.y < base.t0.y);
  assert.ok(eBig.panel.y >= 4 && eBig.panel.y + eBig.panel.height <= 716);
});

test("expandTiles between two decor tiles collapses primary decor, then opposite decor, then shifts", () => {
  const tiles = normalizeTiles(["clock", "decor", "workspaces", "decor", "power"]);
  const base = layoutTiles(tiles, repFor(tiles, { clock: 100, workspaces: 40, power: 40 }), o);
  const dTop = base.t1.alloc;
  const dBot = base.t3.alloc;
  assert.equal(dTop, dBot);

  // Expand by less than dTop: only one decor collapses, outer tiles untouched.
  const e1 = expandTiles(tiles, base, "t2", { x: 4, width: 268, height: 120 }, o);
  assert.equal(e1.rects.t0.y, base.t0.y);
  assert.equal(e1.rects.t4.y, base.t4.y);
  assert.equal(e1.rects.t1.alloc + e1.rects.t3.alloc, dTop + dBot - 80);

  // Expand past both decor tiles combined: both decor tiles hit 0 before outer non-decor move.
  const e2 = expandTiles(tiles, base, "t2", { x: 4, width: 268, height: dTop + dBot + 80 }, o);
  assert.equal(e2.rects.t1.alloc, 0);
  assert.equal(e2.rects.t3.alloc, 0);
  assert.ok(e2.rects.t0.y < base.t0.y || e2.rects.t4.y > base.t4.y);
});

test("expandTiles without decor shifts adjacent modules cleanly", () => {
  const tiles = normalizeTiles(["clock", "workspaces", "power"]);
  const base = layoutTiles(tiles, repFor(tiles, { clock: 100, workspaces: 60, power: 40 }), o);
  const eTop = expandTiles(tiles, base, "t0", { x: 4, width: 268, height: 220 }, o);
  assert.equal(eTop.panel.y, 4);
  assert.equal(eTop.rects.t1.y, base.t1.y + 120);
  assert.equal(eTop.rects.t2.y, base.t2.y + 120);
});

test("expandTiles supports sub-item anchor inside system tile", () => {
  const tiles = normalizeTiles(["clock", "decor", "system", "power"]);
  const base = layoutTiles(tiles, repFor(tiles, { clock: 100, system: 180, power: 26 }), o);
  // Expand middle row of system tile (subY=30, subHeight=28) to height 180 (delta = 152)
  const e = expandTiles(tiles, base, "t2", { x: 4, width: 268, height: 180, subY: 30, subHeight: 28 }, o);
  assert.equal(e.delta, 152);
  assert.equal(e.rects.t2.height, 180 + 152);
  assert.equal(e.rects.t1.alloc, base.t1.alloc - 152);
  assert.equal(e.rects.t0.y, base.t0.y);
  assert.equal(e.rects.t3.y, base.t3.y);
  assert.equal(e.panel.y, base.t2.y + 30 - 152);
});

test("duplicate tiles expand independently by tile id", () => {
  const tiles = normalizeTiles(["clock", "decor", "clock"]);
  const base = layoutTiles(tiles, repFor(tiles, { t0: 80, t2: 80 }), o);
  const eSecond = expandTiles(tiles, base, "t2", { x: 4, width: 268, height: 240 }, o);
  assert.equal(eSecond.rects.t0.y, base.t0.y);
  assert.equal(eSecond.panel.y + eSecond.panel.height, base.t2.y + base.t2.height);
});

test("lerpRect and onEdge mirror horizontally and round pixels", () => {
  const WIN = 1280;
  assert.deepEqual(lerpRect({ x: 0, y: 10, width: 56, height: 30 }, { x: 4, y: 10, width: 268, height: 200 }, 0.5),
    { x: 2, y: 10, width: 162, height: 115 });
  const r = { x: 4, y: 20, width: 268, height: 100 };
  assert.equal(onEdge(r, "left", WIN).x, 4);
  assert.equal(onEdge(r, "right", WIN).x, WIN - 4 - 268);
});
