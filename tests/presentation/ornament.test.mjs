// The decor tile's ornament (presentation/ui/ornament.mjs): it fits whatever room there is.
import { test } from "node:test";
import assert from "node:assert/strict";
import { count, grid } from "../../presentation/ui/ornament.mjs";

test("count: as many as fit, never more than the room", () => {
  for (let room = -3; room < 400; room++) {
    const n = count(room, 8, 17);
    if (n > 0) assert.ok(8 + (n - 1) * 17 <= room, `${room}: ${n}`);
    assert.ok(8 + n * 17 > room, `${room}: one more would fit`);
  }
  assert.equal(count(100, 0, 0), 0); // the font is not measured yet
});

test("grid: every line has the same marks; nothing without room", () => {
  const lines = grid(4, 3).split("\n");
  assert.equal(lines.length, 3);
  for (const l of lines) assert.equal(l.split(" ").length, 4);
  assert.equal(grid(0, 3), "");
  assert.equal(grid(3, 0), "");
});
