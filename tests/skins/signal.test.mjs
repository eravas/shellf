// brut's network signal steps (skins/brut/signal.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { signalStep } from "../../skins/brut/signal.mjs";

test("signalStep: quarters for four steps; 0 for none; clamped", () => {
  const four = (s) => signalStep(s, 4);
  assert.deepEqual([0, 1, 25, 26, 50, 51, 75, 76, 100].map(four), [0, 1, 1, 2, 2, 3, 3, 4, 4]);
  assert.equal(four(130), 4);
  for (const none of [-5, null, undefined, NaN, "60"]) assert.equal(four(none), 0);
  assert.equal(signalStep(60, 0), 0);
});

test("signalStep: small changes inside a step change nothing (no repaint)", () => {
  assert.equal(new Set([56, 58, 59, 60, 63, 70, 75].map((s) => signalStep(s, 4))).size, 1);
});
