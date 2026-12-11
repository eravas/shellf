import { make, loading, errorState, unavailable, action } from "./shape.mjs";

// input (LayoutModel.value): { status: "loading" | "ready" | "unavailable" | "error", error,
//   backend, layout, lastError, last }
// cfg: config.layout ({ cycle: [names], mangoCycle: [names] })
// A click switches to the next layout in the cycle (Illuminated's layout icon).
const LABELS = { dwindle: "dwindle", scrolling: "scroll", scroller: "scroll" };
export const labelOf = (name) => LABELS[name] ?? name;
// Which icon shows the layout: the spiral, a strip of columns, or the general one.
export const modeOf = (name) => ({ dwindle: "dwindle", scroll: "scroll" })[labelOf(name)] ?? "other";

export function derive(input, cfg) {
  if (!input || input.status === "loading") return loading();
  if (input.status === "unavailable") return unavailable(input.error);
  if (input.status === "error") return errorState(input.error);
  const cycle = input.backend === "mango" ? (cfg.mangoCycle ?? ["dwindle", "scroller"]) : cfg.cycle;
  const at = cycle.indexOf(input.layout);
  const next = cycle[(at + 1) % cycle.length];
  const c = make("ok", input.lastError ? "notice" : "normal", labelOf(input.layout),
    { layout: input.layout, mode: modeOf(input.layout), backend: input.backend ?? "", cycle, lastError: input.lastError ?? "", last: input.last ?? null });
  c.actions = cycle.map((name) => action("setLayout", labelOf(name), name !== input.layout,
    Object.assign({ arg: { layout: name }, reason: name === input.layout ? "current" : "" }, name === next && name !== input.layout ? { role: "primary" } : {})));
  return c;
}
