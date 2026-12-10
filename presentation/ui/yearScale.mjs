// Pure: where things stand on the decor tile's scale of the year (YearScale.qml).
import { daysIn, parseIso } from "./calendar.mjs";

const PER_MONTH = 4;   // ticks in a month: its first day, and the quarters after it

// Twelve equal months, 0 to 1 along the year. A tick: { at, month } (month: a month starts here).
export function ticks() {
  const out = [];
  for (let i = 0; i <= 12 * PER_MONTH; i++) out.push({ at: i / (12 * PER_MONTH), month: i % PER_MONTH === 0 });
  return out;
}

// "2026-12-10" → { at, month } (noon of that day, month 0 to 11), or null.
export function dayAt(iso) {
  const d = parseIso(iso);
  return d ? { at: (d.month - 1 + (d.day - 0.5) / daysIn(d.year, d.month)) / 12, month: d.month - 1 } : null;
}
