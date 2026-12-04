import { action, validate as exact } from "./shape.mjs";

// Pure: the exact level action shared by volume, microphone and brightness (Stage 10c).
// `set {percent}` is listed hidden with role "set" and no fixed argument, so exact-match
// can't check it: it must be an integer within detail.setMin..setMax, and the action must be
// enabled (only when the reading is usable). Everything else goes to shape.validate().

export function setAction(usable, reason = "") {
  return action("set", "set level", usable, { hidden: true, role: "set", reason: usable ? "" : reason || "the level isn't readable now" });
}

export function validate(name, c, id, arg) {
  if (id !== "set") return exact(name, c, id, arg);
  const a = (c.actions ?? []).find((x) => x.id === "set");
  if (!a) return `${name} has no action "set"`;
  if (!a.enabled) return `${name} action "set" is disabled${a.reason ? `: ${a.reason}` : ""}`;
  const keys = arg && typeof arg === "object" ? Object.keys(arg) : [];
  if (keys.length !== 1 || keys[0] !== "percent") return `${name} set takes { percent }`;
  const p = arg.percent, lo = c.detail.setMin, hi = c.detail.setMax;
  if (!Number.isInteger(p) || p < lo || p > hi) return `${name} set: percent must be an integer from ${lo} to ${hi}`;
  return "";
}
