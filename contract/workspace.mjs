import { make, loading, errorState, unavailable } from "./shape.mjs";

// input:  adapter snapshot { status, error, kind, focusedOutput,
//           workspaces: [{ key, index, name, output, active, focused, urgent }] }
// cfg:    config.workspaces
// output: this bar's output name (ShellScreen.name)
export function derive(input, cfg, output) {
  if (!input || input.status === "loading") return loading();
  if (input.status === "unavailable") return unavailable(input.error || "no supported compositor detected");
  if (input.status === "error") return errorState(input.error);

  const inSlots = (i) => Number.isInteger(i) && i >= 1 && i <= cfg.count;
  const mine = input.workspaces.filter((w) => w.output === output && w.active);
  // The focused one first, then by index, so the choice is stable.
  mine.sort((a, b) => (b.focused - a.focused) || ((a.index ?? 1e9) - (b.index ?? 1e9)));
  const current = mine[0] ?? null;

  const slot = current && inSlots(current.index) ? current.index : null;
  const activeSlots = [...new Set(mine.map((w) => w.index).filter(inSlots))].sort((a, b) => a - b);
  const urgentSlots = [...new Set(input.workspaces.filter((w) => w.urgent).map((w) => w.index).filter(inSlots))]
    .sort((a, b) => a - b);
  const detail = {
    slot, name: current ? current.name : "", output,
    // Only Hyprland reports output focus; ext-workspace has no focus concept.
    outputFocused: input.focusedOutput == null ? null : input.focusedOutput === output,
    activeSlots, urgentSlots, slotCount: cfg.count, compositor: input.kind,
  };
  const level = urgentSlots.some((s) => s !== slot) ? "notice" : "normal";
  if (slot === null) return make("unmapped", level, current ? current.name : "?", detail);
  return make("ok", level, String(slot), detail);
}
