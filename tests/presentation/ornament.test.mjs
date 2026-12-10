// The decor tile's ornament (presentation/ui/ornament.mjs): it fits whatever room there is.
import { test } from "node:test";
import assert from "node:assert/strict";
import { rule } from "../../presentation/ui/ornament.mjs";

test("rule: never longer than the room, and what is left of the middle mirrors the right", () => {
  for (let n = -3; n < 400; n++) {
    const s = rule(n);
    assert.ok(s.length <= Math.max(0, n), `${n}: ${s}`);
    assert.equal(s.split("").reverse().join("").replace(/[┤├]/g, (c) => (c === "┤" ? "├" : "┤")), s);
  }
});
