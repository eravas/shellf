import { test } from "node:test";
import assert from "node:assert/strict";
import { shiftMonth } from "../../presentation/ui/calendar.mjs";

test("shiftMonth crosses the year both ways", () => {
  assert.deepEqual(shiftMonth({ year: 2026, month: 12 }, 1), { year: 2027, month: 1 });
  assert.deepEqual(shiftMonth({ year: 2026, month: 1 }, -1), { year: 2025, month: 12 });
  assert.deepEqual(shiftMonth({ year: 2026, month: 6 }, 0), { year: 2026, month: 6 });
});
