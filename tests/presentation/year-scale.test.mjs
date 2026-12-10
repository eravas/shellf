// The decor tile's scale of the year (presentation/ui/yearScale.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { dayAt, ticks } from "../../presentation/ui/yearScale.mjs";

test("dayAt: inside its month, in order through the year, leap years too; no date, no pointer", () => {
  let was = 0;
  for (let t = Date.UTC(2028, 0, 1); t <= Date.UTC(2028, 11, 31); t += 86400000) {
    const iso = new Date(t).toISOString().slice(0, 10), d = dayAt(iso);
    assert.equal(d.month, Number(iso.slice(5, 7)) - 1, iso);
    assert.ok(d.at > was && d.at > d.month / 12 && d.at < (d.month + 1) / 12, iso);
    was = d.at;
  }
  assert.equal(dayAt(""), null);
  assert.equal(dayAt(undefined), null);
});

test("ticks: from end to end, thirteen of them at a month's edge", () => {
  const t = ticks();
  assert.deepEqual([t[0].at, t.at(-1).at, t.filter((x) => x.month).length], [0, 1, 13]);
});
