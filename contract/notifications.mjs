import { make, action, loading, errorState, unavailable } from "./shape.mjs";

// input (NotificationModel.value):
//   { status: "off" | "loading" | "ready" | "standby" | "error", error, owner, dnd,
//     live: false when dbus-monitor is missing (ownership is then read once, not followed),
//     items: [{ id, app, summary, bodyRich, bodyText, urgency: "low"|"normal"|"critical",
//               icon, image, actions: [{ id, label }], resident, time, popup, restored? }],
//     storeError: the saved-history file couldn't be read or written ("" = fine) }
// Restored items (from the saved history, negative ids) have no actions and never pop up:
// only dismiss applies to them.
// cfg: { popupsMax }
//
// History is every notification the server still tracks (newest first); popups are the ids
// currently shown as popups, at most popupsMax, newest first. Every per-item action is
// listed with its exact argument, so the generic shape.validate() checks them, and grouped
// by `section` (one per notification) for the generic popovers.
export function derive(input, cfg = {}) {
  const max = cfg.popupsMax ?? 4;
  if (!input || input.status === "loading") {
    const ext = input && input.external === "swaync" ? { external: "swaync", owner: "swaync" } : {};
    return loading(empty(ext));
  }
  const live = { live: input.live !== false };
  if (input.external === "swaync") {
    if (input.status === "unavailable") {
      return unavailable(input.error || "swaync is not running",
        empty(Object.assign({ external: "swaync", owner: "swaync" }, live)));
    }
    if (input.status === "error") {
      return errorState(input.error, empty(Object.assign({ external: "swaync", owner: "swaync" }, live)));
    }
    const count = Math.max(0, Number(input.count ?? 0) || 0);
    const dnd = !!input.dnd;
    const panelOpen = !!input.panelOpen;
    const label = dnd ? (count ? `dnd ${count}` : "dnd") : String(count);
    const c = make(dnd ? "dnd" : "ok", "normal", label, {
      dnd, count, critical: 0, owner: "swaync", external: "swaync", panelOpen,
      items: [], popups: [], sections: [], live: live.live, storeError: "",
    });
    c.actions = [
      action("openPanel", "open notifications", true, { hidden: true }),
      action("closePanel", "close notifications", panelOpen, { role: "dismiss", hidden: true }),
      action("dnd", dnd ? "allow popups" : "do not disturb", true, { arg: { on: !dnd } }),
      action("clear", "clear all", count > 0, count > 0 ? {} : { reason: "no notifications" }),
    ];
    return c;
  }
  if (input.status === "off") return make("off", "normal", "off", empty({ error: "" }));
  if (input.status === "standby") {
    return unavailable(`org.freedesktop.Notifications is owned by ${input.owner || "another program"}; shellf takes it over when that exits`,
      empty(Object.assign({ owner: input.owner ?? "" }, live)));
  }
  if (input.status === "error") return errorState(input.error, empty(live));

  const items = [...(input.items ?? [])].sort((a, b) => b.time - a.time || b.id - a.id);
  const critical = items.filter((n) => n.urgency === "critical").length;
  const dnd = !!input.dnd;
  const popups = items.filter((n) => n.popup).slice(0, max).map((n) => n.id);
  const count = items.length;
  const label = dnd ? (count ? `dnd ${count}` : "dnd") : String(count);
  const storeError = input.storeError ?? "";
  const c = make(dnd ? "dnd" : "ok", critical > 0 ? "critical" : storeError ? "notice" : "normal", label, {
    dnd, count, critical, owner: "shellf", external: "none", panelOpen: false, items, popups, live: live.live, storeError,
    sections: items.map((n) => {
      const b = n.bodyText ?? "";
      return {
        key: `n${n.id}`,
        title: [n.app, n.summary].filter((s) => s).join(" · ") || "(no summary)",
        body: b.length > 240 ? b.slice(0, 239) + "…" : b,
        level: n.urgency === "critical" ? "critical" : "normal",
      };
    }),
  });
  c.actions = [
    action("dnd", dnd ? "allow popups" : "do not disturb", true, { arg: { on: !dnd } }),
    action("clear", "clear all", count > 0, count > 0 ? {} : { reason: "no notifications" }),
  ];
  for (const n of items) {
    const section = `n${n.id}`;
    for (const a of n.actions ?? []) {
      c.actions.push(action("invoke", a.label || (a.id === "default" ? "open" : a.id), true,
        { arg: { id: n.id, action: a.id }, section, closes: true }));
    }
    c.actions.push(action("dismiss", "dismiss", true, { arg: { id: n.id }, section }));
    // A popup's own close-to-history; no button in a list (only popups run it).
    if (n.popup) c.actions.push(action("hide", "hide", true, { arg: { id: n.id }, section, hidden: true }));
  }
  return c;
}

function empty(extra = {}) {
  return Object.assign({ dnd: false, count: 0, critical: 0, owner: "", external: "none", panelOpen: false, items: [], popups: [], sections: [], storeError: "" }, extra);
}
