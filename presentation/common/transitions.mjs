// Pure: workspace change direction (Transitions.qml) and in-bar expansion motion plan.
// Slots 1..n sit on a ring; the change goes the shortest way round, and a tie (exactly
// opposite) goes clockwise. Clockwise means increasing slot numbers (1 -> 2, 6 -> 1 of 6).
export function direction(from, to, n) {
  if (!Number.isInteger(from) || !Number.isInteger(to) || !Number.isInteger(n) || n < 1 || from === to)
    return { direction: "none", steps: 0 };
  const fwd = (((to - from) % n) + n) % n;
  const back = n - fwd;
  return fwd <= back ? { direction: "clockwise", steps: fwd } : { direction: "counterclockwise", steps: back };
}

export const DEFAULT_MOTION = {
  expandMs: 180,
  collapseMs: 140,
  fadeMs: 90,
  easing: "outCubic",
  expandCurve: null,
  collapseCurve: null,
  lift: null,
  crossfade: null,
};

// How an in-bar expansion moves, from config.appearance.motion and tokens.motion.
//   full:    geometry moves over expandMs / collapseMs with curve/easing + crossfade
//   reduced: nothing moves; expanded content fades in and out over fadeMs
//   none:    changes at once
export function motionPlan(policy, tokens, dir) {
  const t = Object.assign({}, DEFAULT_MOTION, tokens ?? {});
  if (policy === "none") return { geometryMs: 0, fadeMs: 0, easing: "linear", curve: null, crossfade: null };
  if (policy === "reduced") return { geometryMs: 0, fadeMs: t.fadeMs, easing: "linear", curve: null, crossfade: null };
  const curve = dir === "collapse" ? t.collapseCurve : t.expandCurve;
  return {
    geometryMs: dir === "collapse" ? t.collapseMs : t.expandMs,
    fadeMs: 0,
    easing: t.easing,
    curve: curve ?? null,
    crossfade: t.crossfade ?? null,
  };
}
