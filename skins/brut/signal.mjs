// The collapsed network row's signal indicator (Stage 10e, the owner's rule): no percentage
// in the bar, only a few steps, so the row changes (and repaints) only when the signal
// crosses a step. The exact value is in the expanded panel. Pure; node-tested.

// signal 0–100 → 0..steps: 0 for no signal (or none reported), else the quarter (for 4
// steps) it falls in: 1–25 → 1, 26–50 → 2, 51–75 → 3, 76–100 → 4.
export function signalStep(signal, steps) {
  if (typeof signal !== "number" || !Number.isFinite(signal) || signal <= 0 || !(steps > 0)) return 0;
  return Math.min(steps, Math.ceil((Math.min(signal, 100) * steps) / 100));
}
