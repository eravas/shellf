// Pure: what NotificationHistory.qml needs beyond drawing.

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const two = (n) => String(n).padStart(2, "0");

// When it came: the time, with the day in front unless that is today.
export function stamp(ms, now) {
  const t = new Date(ms), n = new Date(now);
  const at = `${two(t.getHours())}:${two(t.getMinutes())}`;
  return t.toDateString() === n.toDateString() ? at : `${t.getDate()} ${MONTHS[t.getMonth()]} ${at}`;
}

// What is selected once `gone` is deleted: the one after it, else the one before, else nothing.
export function afterDelete(keys, gone) {
  const i = keys.indexOf(gone);
  return i < 0 ? "" : keys[i + 1] ?? keys[i - 1] ?? "";
}

// How far to scroll so that a row (top, height) shows in a view of `viewH`. One that is taller
// than the view shows its top.
export function scrollTo(y, viewH, top, height) {
  if (top < y || height > viewH) return top;
  return top + height > y + viewH ? top + height - viewH : y;
}
