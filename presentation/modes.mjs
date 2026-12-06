// Pure: a component's presentation mode, as Bar.modeFor decides for bar regions.
// "skin" (the active skin's view) needs a usable skin; without one it is "debug". "plain" is
// the old name of "skin" (the config turns it into "skin" with a notice; accepted here too).
export function modeFor(modes, name, skinOk) {
  const ov = modes && modes.overrides;
  const m = (ov && Object.prototype.hasOwnProperty.call(ov, name) && ov[name]) || (modes && modes.default) || "debug";
  return (m === "skin" || m === "plain") && skinOk ? "skin" : "debug";
}
