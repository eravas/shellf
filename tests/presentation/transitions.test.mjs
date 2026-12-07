import { test } from "node:test";
import assert from "node:assert/strict";
import { direction, motionPlan } from "../../presentation/common/transitions.mjs";

test("direction: shortest way around ring, ties clockwise", () => {
  assert.deepEqual(direction(1, 2, 6), { direction: "clockwise", steps: 1 });
  assert.deepEqual(direction(1, 6, 6), { direction: "counterclockwise", steps: 1 });
  assert.deepEqual(direction(1, 4, 6), { direction: "clockwise", steps: 3 });
  assert.deepEqual(direction(3, 3, 6), { direction: "none", steps: 0 });
});

test("motionPlan: full, reduced, none", () => {
  const tok = { expandMs: 260, collapseMs: 170, fadeMs: 120, easing: "outCubic", expandCurve: [0.2, 0, 0, 1], collapseCurve: [0.4, 0, 1, 1], crossfade: { rowOutMs: 60 } };
  const fExp = motionPlan("full", tok, "expand");
  assert.equal(fExp.geometryMs, 260);
  assert.equal(fExp.fadeMs, 0);
  assert.deepEqual(fExp.curve, [0.2, 0, 0, 1]);
  assert.deepEqual(fExp.crossfade, { rowOutMs: 60 });

  const fCol = motionPlan("full", tok, "collapse");
  assert.equal(fCol.geometryMs, 170);
  assert.deepEqual(fCol.curve, [0.4, 0, 1, 1]);

  assert.deepEqual(motionPlan("reduced", tok, "expand"), { geometryMs: 0, fadeMs: 120, easing: "linear", curve: null, crossfade: null });
  assert.deepEqual(motionPlan("none", tok, "expand"), { geometryMs: 0, fadeMs: 0, easing: "linear", curve: null, crossfade: null });
});
