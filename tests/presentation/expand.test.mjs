import { test } from "node:test";
import assert from "node:assert/strict";
import { stack, expand, lerpRect } from "../../presentation/common/regions.mjs";

// A bar 720 long, 48 thick: top group a, b, c (30 each), bottom group x, y, z (20 each).
const o = { length: 720, thickness: 48, padding: 6, gap: 6 };
const layout = { groups: [{ name: "top", components: ["a", "b", "c"] }, { name: "bottom", components: ["x", "y", "z"] }] };
const items = { a: { length: 30 }, b: { length: 30 }, c: { length: 30 }, x: { length: 20 }, y: { length: 20 }, z: { length: 20 } };
const rects = stack(layout, items, o);
const W = { width: 360 };

test("top: the panel hangs from the region; later regions in the group are pushed down by what it adds", () => {
  const e = expand(rects, "b", Object.assign({ height: 200 }, W), o);
  assert.deepEqual(e.panel, { x: 0, y: rects.b.y, width: 360, height: 200 });
  assert.equal(e.rects.a.y, rects.a.y);                       // before it: still
  assert.equal(e.rects.c.y, rects.c.y + 170);                 // after it: + (200 − 30)
  assert.deepEqual(e.rects.x, rects.x);                       // another group: still
  assert.equal(e.header.y, rects.b.y);
});

test("bottom: the panel grows upward to the region's bottom; earlier regions in the group move up", () => {
  const e = expand(rects, "y", Object.assign({ height: 120 }, W), o);
  const bottom = rects.y.y + rects.y.height;
  assert.equal(e.panel.y + e.panel.height, bottom);
  assert.equal(e.header.y, e.panel.y);                        // the header is the panel's top row
  assert.equal(e.rects.x.y, rects.x.y - 100);                 // pushed up by 120 − 20
  assert.deepEqual(e.rects.z, rects.z);                       // below it: still
  assert.deepEqual(e.rects.a, rects.a);
});

test("the header never leaves the output: clamped, and taller than the bar is capped", () => {
  // The last top region with a tall panel: moved up so it ends at length − padding.
  const e = expand(rects, "c", Object.assign({ height: 900 }, W), o);
  assert.equal(e.panel.height, 720 - 12);
  assert.equal(e.panel.y, 6);
  // The first bottom region growing past the top: clamped at padding.
  const f = expand(rects, "x", Object.assign({ height: 2000 }, W), o);
  assert.deepEqual([f.panel.y, f.panel.height], [6, 708]);
  for (const g of [e, f]) assert.ok(g.header.y >= 6 && g.header.y + g.header.height <= 714);
  // Never smaller than the region itself, never narrower than the bar.
  const s = expand(rects, "a", { width: 10, height: 5 }, o);
  assert.deepEqual([s.panel.height, s.panel.width], [30, 48]);
  // Unknown name: nothing changes.
  assert.equal(expand(rects, "nope", Object.assign({ height: 9 }, W), o).panel, null);
});

test("lerpRect: whole pixels between two rects", () => {
  assert.deepEqual(lerpRect({ x: 0, y: 10, width: 48, height: 30 }, { x: 0, y: 10, width: 360, height: 200 }, 0.5),
    { x: 0, y: 10, width: 204, height: 115 });
  assert.deepEqual(lerpRect({ x: 0, y: 0, width: 0, height: 0, group: "top" }, { x: 0, y: 0, width: 10, height: 10, group: "top" }, 1).group, "top");
});
