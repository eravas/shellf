// Pure: the direction of a workspace change, for the transition hooks (Transitions.qml).
// Slots 1..n sit on a ring; the change goes the shortest way round, and a tie (exactly
// opposite) goes clockwise. Clockwise means increasing slot numbers (1 → 2, 6 → 1 of 6).
// Returns { direction: "clockwise" | "counterclockwise" | "none", steps }.
export function direction(from, to, n) {
  if (!Number.isInteger(from) || !Number.isInteger(to) || !Number.isInteger(n) || n < 1 || from === to)
    return { direction: "none", steps: 0 };
  const fwd = (((to - from) % n) + n) % n;
  const back = n - fwd;
  return fwd <= back ? { direction: "clockwise", steps: fwd } : { direction: "counterclockwise", steps: back };
}
