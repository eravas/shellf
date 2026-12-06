import { make, loading, errorState } from "./shape.mjs";

// Actions every taskbar item supports (hidden from generic buttons; views call directly).
const ACTIONS = ["activate", "close"];

// input: { status: "loading" | "ready" | "error", error,
//          items: [{ key, appId, title, activated, minimized, maximized, fullscreen, icon, screens }] }
export function derive(input) {
  if (!input || input.status === "loading") return loading({ items: [] });
  const items = input.items ?? [];
  if (input.status === "error") return withActions(errorState(input.error, { items }), items);
  if (items.length === 0) return make("empty", "normal", "0", { items });
  return withActions(make("ok", "normal", String(items.length), { items }), items);
}

function withActions(c, items) {
  const any = items.length > 0;
  c.actions = ACTIONS.map((id) => ({
    id,
    label: id,
    hidden: true,
    enabled: any,
  }));
  return c;
}

// Checks invoke() before it reaches TaskbarModel. Returns "" when allowed, else reason.
export function validate(c, id, arg) {
  const a = (c.actions ?? []).find((x) => x.id === id);
  if (!a) return `taskbar has no action "${id}"`;
  if (!a.enabled) return `taskbar action "${id}" is disabled`;
  const okObj = typeof arg === "object" && arg !== null && !Array.isArray(arg);
  const key = okObj && typeof arg.key === "string" ? arg.key : undefined;
  const item = key !== undefined ? (c.detail.items ?? []).find((i) => i.key === key) : null;
  if (!item) return `no taskbar item "${key}"`;
  return "";
}
