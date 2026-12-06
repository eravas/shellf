import { test } from "node:test";
import assert from "node:assert/strict";
import { stack, expand, lerpRect, frameRect, onEdge, freeSpan, membersIn } from "../../presentation/common/regions.mjs";
import { validateLayout } from "../../presentation/common/skinmanifest.mjs";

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

// Stage 10e: framed-group modes. wrap: the frame grows around the panel (width and length);
// overflow: the frame keeps the bar's width and grows only along the bar; the panel overflows
// it sideways. The rows move as expand() says in both.
const WIN = 1366;   // the widened bar window (the output's width)
test("frames, top group: wrap grows around the panel; overflow keeps the bar's width, grows along it", () => {
  const e = expand(rects, "b", Object.assign({ height: 200 }, W), o);
  const wrap = frameRect(e.rects, "top", "wrap", e.panel);
  const over = frameRect(e.rects, "top", "overflow", e.panel);
  const span = { y: rects.a.y, y1: e.rects.c.y + e.rects.c.height };   // a … c, c pushed down by 170
  assert.deepEqual(wrap, { x: 0, y: span.y, width: 360, height: span.y1 - span.y });
  assert.deepEqual(over, { x: 0, y: span.y, width: 48, height: span.y1 - span.y });
  // The panel reaches past the overflow frame sideways, not along the bar.
  assert.ok(e.panel.x + e.panel.width > over.x + over.width);
  assert.ok(e.panel.y >= over.y && e.panel.y + e.panel.height <= over.y + over.height);
  // Collapsed (no panel): both modes are just the regions.
  assert.deepEqual(frameRect(rects, "top", "wrap", null), frameRect(rects, "top", "overflow", null));
  assert.deepEqual(frameRect(rects, "top", "overflow", null), { x: 0, y: 6, width: 48, height: 102 });
});

test("frames, bottom-anchored group growing upward: overflow grows up with the pushed rows, keeps the width", () => {
  const e = expand(rects, "y", Object.assign({ height: 120 }, W), o);
  const over = frameRect(e.rects, "bottom", "overflow", e.panel);
  const before = frameRect(rects, "bottom", "overflow", null);
  assert.equal(over.y + over.height, before.y + before.height);   // the bottom edge stays at the far end
  assert.equal(over.y, e.rects.x.y);                              // the top follows x, pushed up by 100
  assert.equal(over.y, before.y - 100);
  assert.equal(over.width, 48);
  assert.equal(frameRect(e.rects, "bottom", "wrap", e.panel).width, 360);
  // The other group's frame doesn't change.
  assert.deepEqual(frameRect(e.rects, "top", "overflow", null), frameRect(rects, "top", "overflow", null));
});

test("frames at both edges: left as is; right mirrored into the wide window (overflow stays flush with the edge)", () => {
  const e = expand(rects, "b", Object.assign({ height: 200 }, W), o);
  const over = frameRect(e.rects, "top", "overflow", e.panel);
  const wrap = frameRect(e.rects, "top", "wrap", e.panel);
  assert.equal(onEdge(over, "left", WIN).x, 0);
  assert.equal(onEdge(over, "right", WIN).x, WIN - 48);           // against the right edge, bar-wide
  assert.equal(onEdge(wrap, "right", WIN).x, WIN - 360);          // wrap reaches as far in as the panel
  assert.equal(onEdge(e.panel, "right", WIN).x, WIN - 360);       // the panel overflows inward, past the frame
  assert.deepEqual([onEdge(over, "right", WIN).y, onEdge(over, "right", WIN).height], [over.y, over.height]);
});

test("frames: a group showing nothing has none; layout.json's frame is wrap by default, overflow allowed, else an error", () => {
  assert.equal(frameRect({ a: { x: 0, y: 0, width: 48, height: 0, group: "top" } }, "top", "overflow", null), null);
  const ok = validateLayout({ groups: [{ name: "top", components: ["clock"] }, { name: "bottom", components: ["volume"], frame: "overflow" }] });
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.layout.groups.map((g) => g.frame), ["wrap", "overflow"]);
  const bad = validateLayout({ groups: [{ name: "top", components: ["clock"], frame: "spill" }] });
  assert.equal(bad.ok, false);
  assert.match(bad.errors.join(" "), /frame must be one of wrap, overflow/);
});

// Stage 10e: a group's own gap, the free span after the top group, a frame's members.
test("stack: a group's gap replaces the layout's for that group only", () => {
  const items = { a: { hidden: false, length: 30 }, b: { hidden: false, length: 30 }, x: { hidden: false, length: 20 }, y: { hidden: false, length: 20 } };
  const r = stack({ groups: [{ name: "top", components: ["a", "b"] }, { name: "bottom", components: ["x", "y"], gap: 0 }] }, items, o);
  assert.equal(r.b.y - (r.a.y + r.a.height), 6);
  assert.equal(r.y.y, r.x.y + r.x.height);            // touching
  assert.equal(r.y.y + r.y.height, 720 - 6);
  assert.equal(validateLayout({ groups: [{ name: "top", components: ["clock"], gap: 0 }] }).layout.groups[0].gap, 0);
  assert.equal(validateLayout({ groups: [{ name: "top", components: ["clock"] }] }).layout.groups[0].gap, null);
  assert.match(validateLayout({ groups: [{ name: "top", components: ["clock"], gap: -1 }] }).errors.join(), /gap must be/);
});

test("freeSpan: from the top group's end to the next group's start; padding when a group is empty", () => {
  const rects = { a: { x: 0, y: 6, width: 48, height: 30, group: "top" }, b: { x: 0, y: 42, width: 48, height: 30, group: "top" },
    x: { x: 0, y: 650, width: 48, height: 20, group: "bottom" }, h: { x: 0, y: 600, width: 48, height: 0, group: "bottom" } };
  assert.deepEqual(freeSpan(rects, { length: 720, padding: 6 }), { y: 72, height: 578 });
  assert.deepEqual(freeSpan({ x: rects.x }, { length: 720, padding: 6 }), { y: 6, height: 644 });
  assert.deepEqual(freeSpan({ a: rects.a }, { length: 720, padding: 6 }), { y: 36, height: 678 });
  // A middle group that shows something ends the span; overlapping groups give 0, never negative.
  assert.equal(freeSpan(Object.assign({ m: { x: 0, y: 300, width: 48, height: 40, group: "middle" } }, rects), { length: 720, padding: 6 }).height, 228);
  assert.equal(freeSpan({ a: rects.a, z: { x: 0, y: 20, width: 48, height: 5, group: "bottom" } }, { length: 720, padding: 6 }).height, 0);
});

test("membersIn: the group's shown rects relative to the frame rect", () => {
  const rects = { x: { x: 0, y: 600, width: 48, height: 20, group: "bottom" }, y: { x: 0, y: 620, width: 48, height: 30, group: "bottom" },
    a: { x: 0, y: 6, width: 48, height: 30, group: "top" }, z: { x: 0, y: 650, width: 48, height: 0, group: "bottom" } };
  const fr = frameRect(rects, "bottom", "wrap", null);
  assert.deepEqual(membersIn(rects, "bottom", fr), { x: { x: 0, y: 0, width: 48, height: 20 }, y: { x: 0, y: 20, width: 48, height: 30 } });
  assert.deepEqual(membersIn(rects, "bottom", null), {});
});

test("expand: never extends towards the near screen edge when want.x > 0", () => {
  const e = expand(rects, "b", { x: 4, width: 268, height: 200 }, o);
  assert.equal(e.panel.x, 4);
  assert.equal(onEdge(e.panel, "left", WIN).x, 4);
  assert.equal(onEdge(e.panel, "right", WIN).x + e.panel.width, WIN - 4);
});

test("expand: cross-group collision pushes other groups out of the way (offscreen if needed), honoring frame headroom", () => {
  // Bottom group's first region expands high enough to collide with top group, including 17 px headroom.
  const tall = { a: { x: 0, y: 4, width: 96, height: 80, group: "top" },
    b: { x: 0, y: 88, width: 96, height: 80, group: "top" },
    x: { x: 0, y: 200, width: 96, height: 28, group: "bottom" },
    y: { x: 0, y: 228, width: 96, height: 28, group: "bottom" } };
  const e = expand(tall, "x", { x: 4, width: 268, height: 150 }, { length: 300, padding: 4, gap: 4, headroom: { bottom: 17 } });
  // x bottom = 228 -> panel y = 228 - 150 = 78; headroom reaches 78 - 17 = 61; gap 4 -> top group must end at <= 57.
  assert.equal(e.panel.y, 78);
  assert.equal(e.rects.b.y + e.rects.b.height, 57);
  // Internal spacing of top group preserved; a pushed offscreen above (< 0).
  assert.equal(e.rects.b.y - (e.rects.a.y + e.rects.a.height), 4);
  assert.ok(e.rects.a.y < 0);

  // Top group's last region expands down into bottom group (pushing it down, offscreen if needed).
  const f = expand(tall, "b", { x: 4, width: 268, height: 160 }, { length: 300, padding: 4, gap: 4, headroom: { bottom: 17 } });
  // b panel = 88..248; bottom group has 17 px headroom so x.y - 17 >= 248 + 4 -> x.y >= 269.
  assert.equal(f.rects.x.y, 269);
  assert.equal(f.rects.y.y, 297);
});

test("expand: wide horizontal panel spans across output on both left and right edges", () => {
  const wideW = 1280;
  const maxW = wideW - 4 - 4;
  const e = expand(rects, "b", { x: 4, width: maxW, height: 136 }, { length: 720, padding: 4, gap: 4 });
  assert.equal(e.panel.x, 4);
  assert.equal(e.panel.width, 1272);
  const leftEdge = onEdge(e.panel, "left", wideW);
  const rightEdge = onEdge(e.panel, "right", wideW);
  assert.equal(leftEdge.x, 4);
  assert.equal(leftEdge.x + leftEdge.width, 1276);
  assert.equal(rightEdge.x, 4);
  assert.equal(rightEdge.x + rightEdge.width, 1276);
});
