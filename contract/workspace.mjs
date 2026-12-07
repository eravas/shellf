import { make, loading, errorState, unavailable, action } from "./shape.mjs";

const MAX_WORKSPACES = 20;

// input:  adapter snapshot { status, error, kind, focusedOutput,
//           workspaces: [{ key, index, name, output, active, focused, urgent }],
//           canActivate, activateNote (why not, when it can't) }
// cfg:    config.workspaces (cfg.count caps collapsed tile slots; expanded view grows up to 20)
// output: this bar's output name (ShellScreen.name)
export function derive(input, cfg, output) {
  if (!input || input.status === "loading") return loading();
  if (input.status === "unavailable") return unavailable(input.error || "no supported compositor detected");
  if (input.status === "error") return errorState(input.error);

  const inRange = (i) => Number.isInteger(i) && i >= 1 && i <= MAX_WORKSPACES;
  const list = input.workspaces ?? [];
  const mine = list.filter((w) => w.output === output && w.active);
  // The focused one first, then by index, so the choice is stable.
  mine.sort((a, b) => (b.focused - a.focused) || ((a.index ?? 1e9) - (b.index ?? 1e9)));
  const current = mine[0] ?? null;

  const slot = current && inRange(current.index) ? current.index : null;
  const activeSlots = [...new Set(mine.map((w) => w.index).filter(inRange))].sort((a, b) => a - b);
  const urgentSlots = [...new Set(list.filter((w) => w.urgent).map((w) => w.index).filter(inRange))]
    .sort((a, b) => a - b);
  // Hyprland creates a numbered workspace on demand; ext-workspace can only activate one
  // that exists, and on MangoWC/Sway it has to be in this output's group.
  const here = new Set(list.filter((w) => w.output === output).map((w) => w.index).filter(inRange));
  const existingSlots = [...here].sort((a, b) => a - b);

  let maxSeen = 0;
  for (const s of activeSlots) if (s > maxSeen) maxSeen = s;
  for (const s of urgentSlots) if (s > maxSeen) maxSeen = s;
  for (const s of existingSlots) if (s > maxSeen) maxSeen = s;
  const collapsedMax = Math.max(1, Math.min(MAX_WORKSPACES, cfg.count));
  const expandedCount = Math.min(MAX_WORKSPACES, Math.max(collapsedMax, maxSeen));

  const detail = {
    slot, name: current ? current.name : "", output,
    // Only Hyprland reports output focus; ext-workspace has no focus concept.
    outputFocused: input.focusedOutput == null ? null : input.focusedOutput === output,
    activeSlots, urgentSlots, existingSlots,
    collapsedMax,
    slotCount: expandedCount,
    compositor: input.kind,
    // Each slot's name from config (workspaces.names), "" where none is set, so a
    // presentation can name the slots without reading config.
    slotNames: Array.from({ length: expandedCount }, (_, i) => { const n = (cfg.names ?? [])[i]; return typeof n === "string" ? n : ""; }),
  };

  const level = urgentSlots.some((s) => s !== slot) ? "notice" : "normal";
  // Several tags shown at once (MangoWC): the label names every active slot ("1+3"), so
  // every presentation that draws the label shows them all; `slot` stays the focused one.
  const label = activeSlots.length > 1 && slot !== null ? activeSlots.join("+") : String(slot);
  const c = slot === null ? make("unmapped", level, current ? current.name : "?", detail)
    : make("ok", level, label, detail);
  c.actions = Array.from({ length: expandedCount }, (_, i) => {
    const s = i + 1;
    const why = !input.canActivate ? (input.activateNote || "this compositor can't switch workspaces from the shell")
      : s === slot && activeSlots.length <= 1 ? "current"
      : input.kind !== "hyprland" && !here.has(s) ? `no workspace ${s} on ${output}` : "";
    return action("activate", String(s), why === "", { arg: { slot: s }, closes: true, reason: why });
  });
  return c;
}
