// Pure: the popover's behaviour rules that don't need a window (PopoverBehavior.qml).
// No colours, sizes or component names: those belong to the look or the contract.

// The rows a popover shows, in order: actions without a known section first, then each
// section's header row (not focusable) followed by its actions. Hidden actions are run by
// their role only, so they get no row. Sections with no visible action get no header.
//   actions: contract.actions; sections: contract.detail.sections ([{key, title, body, level}])
export function rows(actions, sections) {
  const shown = (actions ?? []).filter((a) => !a.hidden);
  const secs = sections ?? [];
  const out = shown.filter((a) => !a.section || !secs.some((s) => s.key === a.section)).map((a) => ({ action: a, head: null }));
  for (const sec of secs) {
    const own = shown.filter((a) => a.section === sec.key);
    if (own.length === 0) continue;
    out.push({ action: null, head: sec });
    for (const a of own) out.push({ action: a, head: null });
  }
  return out;
}

// A key that changes exactly when the list of buttons changes (id and argument of each),
// not when only labels or enabled flags do (a volume step relabels; power's confirm replaces).
export function actionsKey(list) {
  return list.filter((r) => r.action).map((r) => r.action.id + JSON.stringify(r.action.arg ?? null)).join("|");
}

const focusable = (r) => !!(r && r.action && r.action.enabled);

// Where focus goes after the rows were rebuilt. Same list: stay on `prev` if it can still
// take focus. Changed list, or `prev` can't: the first enabled button (actions are ordered
// so that it is the safe one: power's cancel). -1: nothing can take focus.
export function focusAfter(list, sameList, prev) {
  if (sameList && focusable(list[prev])) return prev;
  return list.findIndex(focusable);
}

// Why buttons are disabled: each reason once, at most three; "current" isn't a reason (it
// marks the selected entry).
export function reasons(actions) {
  return (actions ?? []).filter((a) => !a.hidden && !a.enabled && a.reason && a.reason !== "current")
    .map((a) => a.reason).filter((v, i, xs) => xs.indexOf(v) === i).slice(0, 3);
}

export const PLACEMENTS = ["beside", "expandFromAnchor"];

// The popover's height: its content plus padding, but never taller than the output allows
// (then it scrolls). `beside` keeps a margin of two paddings (as Stages 3a–9 did);
// `expandFromAnchor` may use the whole output height.
export function fitHeight(placement, contentH, pad, outH) {
  const room = placement === "expandFromAnchor" ? outH : outH - 2 * pad;
  return Math.min(contentH + 2 * pad, room);
}

// Where the popover sits, as layer-shell margins on a surface anchored to the bar's edge
// and the output's top. Its x needs no margin for `expandFromAnchor`: a layer surface with
// exclusive zone 0 is placed beside the bar's exclusive zone, so its near edge is the bar's
// inner edge. `beside` keeps the look's gap from the bar.
//   anchor: {x, y, width, height} in output coordinates (Bar.qml), or null (top of the output)
// Returns { top, side }: the top margin (anchor top, clamped so the popover stays on the
// output) and the margin on the bar's side.
export function place(placement, anchor, popH, outH, gap) {
  const y = anchor ? anchor.y : 0;
  const top = Math.max(0, Math.min(y, outH - popH));
  return { top, side: placement === "expandFromAnchor" ? 0 : gap };
}

// The rect of a bar item in output coordinates, from its rect in the bar window. A hidden
// item (or none) anchors at the top of the bar's item column, as an IPC open of a component
// the skin hides would.
//   edge: "left" | "right"; outW: output width; thickness: the bar's; item: {x, y, width,
//   height, visible} in bar-window coordinates or null; top: the item column's top.
export function anchorRect(edge, outW, thickness, item, top) {
  const x0 = edge === "right" ? outW - thickness : 0;
  if (!item || !item.visible) return { x: x0, y: top, width: thickness, height: 0 };
  return { x: x0 + item.x, y: item.y, width: item.width, height: item.height };
}
