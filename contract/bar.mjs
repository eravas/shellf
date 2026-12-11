import { make, action } from "./shape.mjs";

// Where the bar is. input (BarModel.value): { edge, configured (bar.edge in the config), lastError }
export function derive(input) {
  const edge = input.edge;
  const c = make("ok", input.lastError ? "notice" : "normal", edge, { edge, configured: input.configured, lastError: input.lastError ?? "" });
  c.actions = ["left", "right", "top", "bottom"].map((e) =>
    action("setEdge", e, e !== edge, { arg: { edge: e }, reason: e === edge ? "current" : "" }));
  return c;
}
