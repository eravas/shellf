// The clock's month calendar (changes.md §9), pure: the weeks of a month starting on a given
// first day of the week, today marked. No Qt; the QML adds the locale's names.

// Days in `month` (1–12) of `year`: leap years by the Gregorian rule.
export function daysIn(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

// The weekday (0 = Sunday … 6 = Saturday) of the first of the month.
export function firstWeekday(year, month) {
  return new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
}

// year, month (1–12); firstDay: the locale's first day of the week (0 = Sunday … 6, as
// QML's Locale.firstDayOfWeek and Date.getDay); today: { year, month, day } or null.
// → { weekdays: [7 weekday numbers in column order], weeks: [[7 cells]] } where a cell is
//   { day, inMonth, today }; days of the neighbouring months fill the first and last weeks
//   (inMonth false), and there are only as many weeks as the month needs (4–6).
export function monthGrid(year, month, firstDay, today) {
  const fd = ((firstDay % 7) + 7) % 7;
  const weekdays = Array.from({ length: 7 }, (_, i) => (fd + i) % 7);
  const lead = (firstWeekday(year, month) - fd + 7) % 7;
  const n = daysIn(year, month);
  const prevN = month === 1 ? daysIn(year - 1, 12) : daysIn(year, month - 1);
  const isToday = (d) => !!today && today.year === year && today.month === month && today.day === d;
  const cells = [];
  for (let i = 0; i < lead; i++) cells.push({ day: prevN - lead + 1 + i, inMonth: false, today: false });
  for (let d = 1; d <= n; d++) cells.push({ day: d, inMonth: true, today: isToday(d) });
  for (let d = 1; cells.length % 7 !== 0; d++) cells.push({ day: d, inMonth: false, today: false });
  const weeks = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return { weekdays, weeks };
}

// The month `n` months from { year, month }.
export function shiftMonth(d, n) {
  const k = d.year * 12 + d.month - 1 + n;
  return { year: Math.floor(k / 12), month: ((k % 12) + 12) % 12 + 1 };
}

// "2026-12-04" → { year, month, day }, or null.
export function parseIso(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s ?? ""));
  if (!m) return null;
  const v = { year: +m[1], month: +m[2], day: +m[3] };
  return v.month >= 1 && v.month <= 12 && v.day >= 1 && v.day <= daysIn(v.year, v.month) ? v : null;
}
