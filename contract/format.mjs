// Pure date/time formatting for the clock contract, Qt-style tokens, English names.
// Supported: yyyy yy MMMM MMM MM M dddd ddd dd d HH H hh h mm m AP ap 'literal'.
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July",
  "August", "September", "October", "November", "December"];
const pad = (n) => String(n).padStart(2, "0");

// t: { year, month (1–12), day, weekday (0 = Sunday), hours, minutes }
export function formatTime(fmt, t) {
  if (typeof fmt !== "string" || !t) return "";
  const mon = MONTHS[(t.month ?? 1) - 1] ?? "";
  const day = DAYS[t.weekday ?? 0] ?? "";
  const h12 = t.hours % 12 === 0 ? 12 : t.hours % 12;
  const tokens = {
    yyyy: () => String(t.year), yy: () => pad(t.year % 100),
    MMMM: () => mon, MMM: () => mon.slice(0, 3),
    MM: () => pad(t.month), M: () => String(t.month),
    dddd: () => day, ddd: () => day.slice(0, 3),
    dd: () => pad(t.day), d: () => String(t.day),
    HH: () => pad(t.hours), H: () => String(t.hours),
    hh: () => pad(h12), h: () => String(h12),
    mm: () => pad(t.minutes), m: () => String(t.minutes),
    AP: () => (t.hours < 12 ? "AM" : "PM"), ap: () => (t.hours < 12 ? "am" : "pm"),
  };
  return fmt.replace(/'([^']*)'|yyyy|yy|MMMM|MMM|MM|M|dddd|ddd|dd|d|HH|H|hh|h|mm|m|AP|ap/g,
    (tok, literal) => (literal !== undefined ? literal : tokens[tok]()));
}
