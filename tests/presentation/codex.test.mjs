import { test } from "node:test";
import assert from "node:assert/strict";
import { shiftMonth } from "../../presentation/ui/calendar.mjs";
import { risePanel } from "../../presentation/common/regions.mjs";

test("shiftMonth crosses the year both ways", () => {
  assert.deepEqual(shiftMonth({ year: 2026, month: 12 }, 1), { year: 2027, month: 1 });
  assert.deepEqual(shiftMonth({ year: 2026, month: 1 }, -1), { year: 2025, month: 12 });
  assert.deepEqual(shiftMonth({ year: 2026, month: 6 }, 0), { year: 2026, month: 6 });
});

test("risePanel: starts at the tile, past the bar, kept on the screen; fits a small one", () => {
  const o = { width: 1366, height: 768, thickness: 44, padding: 4, horizontal: true }, want = { width: 1120, height: 620 };
  assert.deepEqual(risePanel({ x: 4, y: 0, width: 166, height: 44 }, want, o),
    { from: { x: 4, y: 44, width: 166, height: 0 }, panel: { x: 4, y: 44, width: 1120, height: 620 } });
  assert.equal(risePanel({ x: 900, y: 0, width: 166, height: 44 }, want, o).panel.x, 1366 - 4 - 1120);
  assert.equal(risePanel(null, want, o).panel.x, 123);
  const v = risePanel({ x: 0, y: 700, width: 96, height: 60 }, want, Object.assign({}, o, { thickness: 96, horizontal: false }));
  assert.deepEqual(v.panel, { x: 96, y: 144, width: 1120, height: 620 });
  const small = risePanel(null, want, Object.assign({}, o, { width: 800, height: 480 })).panel;
  assert.ok(small.width === 792 && small.height === 432);
});
