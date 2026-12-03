// Pure: which presentation a component uses, as Bar.modeFor decides for bar slots.
// `real` has no files yet, and `plain` needs a usable skin; both fall back to debug.
export function modeFor(modes, name, skinOk) {
  const m = (modes && modes.overrides && modes.overrides[name]) || (modes && modes.default) || "debug";
  return m === "plain" && skinOk ? "plain" : "debug";
}
