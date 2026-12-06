// Pure: the rules for setting a level (volume, microphone, brightness), Stage 10c. Both the
// exact `set {percent}` action and `step {delta}` end in the model's one write path,
// setPercent(); step only computes its target here first.

// Per component: the range `set` accepts (and a presentation shows), and the step clamp.
export const VOLUME = { min: 0, max: 100 };
export const BRIGHTNESS = { min: 1, max: 100 };   // the floor: a step or set never blanks the panel

// The target of a step, exactly as steps always worked:
//   from a level, rounded, add delta and clamp to [min, max];
//   a step up never lowers a level that is already above max (PipeWire volume can be 130 %);
//   a step down from above max lands on max at most.
export function stepTarget(current, delta, rules) {
  if (!Number.isFinite(current) || !Number.isFinite(delta)) return rules.min;
  const cur = Math.round(current);
  if (delta >= 0 && cur >= rules.max) return cur;
  return Math.min(rules.max, Math.max(rules.min, cur + delta));
}

// Whether `set` may take this value: an integer within the rules' range.
export function settable(percent, rules) {
  return Number.isInteger(percent) && percent >= rules.min && percent <= rules.max;
}
