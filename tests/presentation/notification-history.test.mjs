// The notifications panel's list, the parts without a window (presentation/ui/notificationHistory.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { stamp, afterDelete, scrollTo } from "../../presentation/ui/notificationHistory.mjs";

test("stamp: the time, and the day unless it is today", () => {
  const now = new Date(2026, 11, 10, 14, 30).getTime();
  assert.equal(stamp(new Date(2026, 11, 10, 9, 5).getTime(), now), "09:05");
  assert.equal(stamp(new Date(2026, 11, 9, 23, 59).getTime(), now), "9 Dec 23:59");
});

test("afterDelete: the next one, else the one before, else nothing", () => {
  assert.deepEqual(["a", "c", "x"].map((k) => afterDelete(["a", "b", "c"], k)), ["b", "b", ""]);
  assert.equal(afterDelete(["a"], "a"), "");
});

test("scrollTo: only as far as needed; a row taller than the view shows its top", () => {
  assert.equal(scrollTo(50, 100, 60, 20), 50);
  assert.equal(scrollTo(50, 100, 10, 20), 10);
  assert.equal(scrollTo(50, 100, 140, 20), 60);
  assert.equal(scrollTo(0, 100, 40, 300), 40);
});
