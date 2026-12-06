// The common contract shape. Every derive() returns make(...), so fields are never missing.
export const LEVELS = ["normal", "notice", "warning", "critical"];

export function make(state, level, label, detail = {}) {
  return {
    state,
    level,
    label: label === "" || label == null ? "—" : String(label),
    detail: Object.assign({ error: "" }, detail),
    actions: [], // set by components that have actions (Stage 2: tray; Stage 3a: controls)
  };
}

// One action. `arg` is the exact argument a plain press sends (a list may hold the same id
// several times with different args: step ±5, activate slot 1..N). Optional hints for any
// presentation: `role` ("primary": a click on the bar item; "up"/"down": wheel and arrow
// keys; "open"/"dismiss": a popover opening/closing), `closes` (a popover closes after it),
// `hidden` (no button; only its role runs it), `reason` (why it is disabled).
export function action(id, label, enabled = true, extra = {}) {
  return Object.assign({ id, label, enabled: !!enabled }, extra);
}

const SECRET_KEY = /^(password|passphrase|response|secret|token)$/i;
export function safeJson(v) {
  const seen = new WeakSet();
  try {
    return JSON.stringify(v, (k, val) => {
      if (k && SECRET_KEY.test(k)) return "[redacted]";
      if (typeof val === "object" && val !== null) {
        if (seen.has(val)) return "[circular]";
        seen.add(val);
      }
      return val;
    });
  } catch (e) {
    return "[unserializable]";
  }
}

// The generic invoke() check: the call must match a listed action, id and argument, and
// that action must be enabled. Returns "" when allowed, else the reason. (The tray has its
// own validate(), because its arguments are per item and per click.)
export function validate(name, c, id, arg) {
  const same = (c.actions ?? []).filter((a) => a.id === id);
  if (same.length === 0) return `${name} has no action "${id}"`;
  const match = same.find((a) => sameArg(a.arg, arg));
  if (!match) return `${name} action "${id}" does not take ${safeJson(arg ?? {})}`;
  if (!match.enabled) return `${name} action "${id}" is disabled${match.reason ? `: ${match.reason}` : ""}`;
  return "";
}

// Only a missing argument (undefined or null) counts as {}. Anything else must be a plain
// object with the same keys and the same primitive values: an array, string, number or
// boolean never matches (before Stage 10e, Object.keys made [], "", 0 and false equal {},
// and "ab" equal ["a", "b"]).
const isPlain = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
export function sameArg(a, b) {
  const x = a ?? {}, y = b ?? {};
  if (!isPlain(x) || !isPlain(y)) return false;
  const kx = Object.keys(x), ky = Object.keys(y);
  return kx.length === ky.length && kx.every((k) => Object.prototype.hasOwnProperty.call(y, k) && x[k] === y[k]);
}

// Shared states. Labels are short because the debug bar is narrow.
export const loading = (detail) => make("loading", "normal", "…", detail);
export const errorState = (msg, detail) => make("error", "notice", "err", Object.assign({}, detail, { error: msg || "unknown error" }));
export const unavailable = (msg, detail) => make("unavailable", "notice", "n/a", Object.assign({}, detail, { error: msg || "unavailable" }));
