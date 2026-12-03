import { make, loading, errorState } from "./shape.mjs";

// Actions every tray item may take. `menu` needs hasMenu. The per-item fields (hasMenu,
// onlyMenu) are in detail.items, so a presentation knows what a click on an item means.
const ACTIONS = ["activate", "secondaryActivate", "scroll", "menu"];

// input: { status: "loading" | "ready" | "error", error, items: [{ key, id, title, status,
//          icon, tooltip, hasMenu, onlyMenu }] }
export function derive(input) {
  if (!input || input.status === "loading") return loading({ items: [] });
  const items = input.items ?? [];
  if (input.status === "error") return withActions(errorState(input.error, { items }), items);
  if (items.length === 0) return make("empty", "normal", "0", { items });
  const attention = items.some((i) => i.status === "needsAttention");
  return withActions(make("ok", attention ? "notice" : "normal", String(items.length), { items }), items);
}

function withActions(c, items) {
  const any = items.length > 0;
  c.actions = ACTIONS.map((id) => ({
    id,
    label: id,
    enabled: id === "menu" ? items.some((i) => i.hasMenu) : any,
  }));
  return c;
}

// Checks an invoke() before it reaches the model. Returns "" when allowed, else the reason.
// arg: { key } for every action; plus { delta, horizontal } for scroll and
// { window, x, y } for menu.
export function validate(c, id, arg) {
  const a = (c.actions ?? []).find((x) => x.id === id);
  if (!a) return `tray has no action "${id}"`;
  if (!a.enabled) return `tray action "${id}" is disabled`;
  const key = arg && arg.key;
  const item = (c.detail.items ?? []).find((i) => i.key === key);
  if (!item) return `no tray item "${key}"`;
  if (id === "menu" && !item.hasMenu) return `tray item "${key}" has no menu`;
  if (id === "menu" && (!arg.window || !Number.isFinite(arg.x) || !Number.isFinite(arg.y))) return "menu needs window, x and y";
  if (id === "scroll" && !Number.isFinite(arg.delta)) return "scroll needs a numeric delta";
  return "";
}
