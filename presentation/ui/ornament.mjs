// Pure: the decor tile's ornament (Decor.qml), a grid of + as lines of text.

// How many marks fit in `room` when each takes `mark` and the next one starts `step` further on.
export function count(room, mark, step) {
  return mark > 0 && step > 0 && room >= mark ? Math.floor((room - mark) / step) + 1 : 0;
}

// `rows` lines of `columns` marks, a space between two marks.
export function grid(columns, rows) {
  if (columns < 1 || rows < 1) return "";
  return Array(rows).fill(Array(columns).fill("+").join(" ")).join("\n");
}
