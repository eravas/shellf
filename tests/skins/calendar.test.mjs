// brut's month calendar (skins/brut/calendar.mjs): month lengths, leap years, first day of the week.
import { test } from "node:test";
import assert from "node:assert/strict";
import { daysIn, firstWeekday, monthGrid, parseIso } from "../../skins/brut/calendar.mjs";

test("daysIn: month lengths and the Gregorian leap rule (4, 100, 400)", () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((m) => daysIn(2025, m)), [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]);
  assert.equal(daysIn(2024, 2), 29);
  assert.equal(daysIn(1900, 2), 28);
  assert.equal(daysIn(2000, 2), 29);
  assert.equal(daysIn(2100, 2), 28);
});

test("monthGrid: December 2026 with Monday first (it starts on a Tuesday)", () => {
  assert.equal(firstWeekday(2026, 12), 2);
  const g = monthGrid(2026, 12, 1, { year: 2026, month: 12, day: 4 });
  assert.deepEqual(g.weekdays, [1, 2, 3, 4, 5, 6, 0]);
  assert.equal(g.weeks.length, 5);
  assert.deepEqual(g.weeks[0].map((c) => c.day), [30, 1, 2, 3, 4, 5, 6]);
  assert.equal(g.weeks[0][0].inMonth, false);
  assert.deepEqual(g.weeks[0].filter((c) => c.today).map((c) => c.day), [4]);
  assert.deepEqual(g.weeks[4].map((c) => [c.day, c.inMonth]), [[28, true], [29, true], [30, true], [31, true], [1, false], [2, false], [3, false]]);
});

test("monthGrid: Sunday first, and a Saturday-first locale", () => {
  const s = monthGrid(2026, 12, 0, null);
  assert.deepEqual(s.weekdays, [0, 1, 2, 3, 4, 5, 6]);
  assert.deepEqual(s.weeks[0].slice(0, 3).map((c) => [c.day, c.inMonth]), [[29, false], [30, false], [1, true]]);
  const sat = monthGrid(2026, 12, 6, null);
  assert.deepEqual(sat.weekdays, [6, 0, 1, 2, 3, 4, 5]);
  assert.equal(sat.weeks[0].findIndex((c) => c.inMonth && c.day === 1), 3);
});

test("monthGrid: 4, 5 and 6 weeks; leap February; January takes December's tail", () => {
  assert.equal(monthGrid(2026, 2, 0, null).weeks.length, 4);        // Feb 2026 starts on a Sunday, 28 days
  assert.equal(monthGrid(2026, 8, 1, null).weeks.length, 6);        // Aug 2026: Saturday the 1st, Monday first
  const feb = monthGrid(2024, 2, 1, null).weeks.flat().filter((c) => c.inMonth);
  assert.equal(feb.length, 29);
  const jan = monthGrid(2027, 1, 1, null);
  assert.deepEqual(jan.weeks[0].filter((c) => !c.inMonth).map((c) => c.day), [28, 29, 30, 31]);
  for (const g of [jan, monthGrid(2026, 8, 1, null)]) for (const w of g.weeks) assert.equal(w.length, 7);
});

test("parseIso: valid dates only", () => {
  assert.deepEqual(parseIso("2026-12-04"), { year: 2026, month: 12, day: 4 });
  assert.equal(parseIso("2026-02-29"), null);
  assert.deepEqual(parseIso("2024-02-29"), { year: 2024, month: 2, day: 29 });
  for (const bad of ["", null, "2026-13-01", "26-12-04", "2026-12-4"]) assert.equal(parseIso(bad), null);
});
