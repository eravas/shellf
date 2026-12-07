// Network signal steps (presentation/ui/signal.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { signalStep, stepped } from "../../presentation/ui/signal.mjs";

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

test("stepped: a signal wandering around an edge keeps its step; a clear move changes it", () => {
  let shown = -1;
  const seen = [];
  for (const s of [49, 51, 49, 49, 51, 53, 53, 52, 54, 53, 49, 52, 51]) { shown = stepped(s, 4, shown, 5); seen.push(shown); }
  assert.deepEqual([...new Set(seen)], [2]);
  assert.equal(stepped(56, 4, 2, 5), 3);
  assert.equal(stepped(55, 4, 2, 5), 2);
  assert.equal(stepped(44, 4, 3, 5), 2);
  assert.equal(stepped(46, 4, 3, 5), 3);
  assert.equal(stepped(90, 4, 1, 5), 4);
  assert.equal(stepped(0, 4, 3, 5), 0);
  assert.equal(stepped(30, 4, 0, 5), 2);
  assert.equal(stepped(30, 4, -1, 5), 2);
});
