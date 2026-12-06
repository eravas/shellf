import { make, action } from "./shape.mjs";

export const SESSION_ACTIONS = ["lock", "suspend", "logout", "reboot", "poweroff"];

// input (PowerModel.value): { pending: "" | action (waiting for confirm), busy: "" | action
//   (its command is running), dryRun, needsConfirm: [action], confirmMs,
//   last: null | { action, argv, dryRun, ok, error } }
export function derive(input) {
  const i = input ?? {};
  const needsConfirm = Array.isArray(i.needsConfirm) ? i.needsConfirm : [];
  const detail = {
    pending: i.pending ?? "", busy: i.busy ?? "", dryRun: i.dryRun === true,
    needsConfirm, last: i.last ?? null,
  };
  const tag = i.dryRun ? "dry" : "pwr"; // dry-run is visible on the bar itself

  if (detail.pending) {
    const c = make("confirm", "warning", `${detail.pending}?`, detail);
    // Cancel first, so the default (first focused) choice is the safe one.
    c.actions = [
      action("cancel", "cancel", true, { role: "dismiss" }),
      action("confirm", `${detail.pending}: confirm`, true, { closes: true }),
    ];
    return c;
  }

  const failed = i.last && !i.last.ok && !detail.busy;
  const c = detail.busy ? make("running", "normal", "…", detail)
    : failed ? make("error", "notice", tag, Object.assign({}, detail, { error: `${i.last.action}: ${i.last.error}` }))
    : make("idle", "normal", tag, detail);
  c.actions = (failed ? [action("clearError", "dismiss", true, { role: "dismiss" })] : []).concat(
    SESSION_ACTIONS.map((id) => {
      const confirm = needsConfirm.includes(id);
      return action(id, confirm ? `${id}…` : id, !detail.busy, { closes: !confirm, reason: detail.busy ? `${detail.busy} is running` : "" });
    }));
  return c;
}
