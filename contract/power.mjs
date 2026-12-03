import { make, action } from "./shape.mjs";

export const SESSION_ACTIONS = ["lock", "suspend", "logout", "reboot", "poweroff"];

// input (PowerModel.value): { pending: "" | action (waiting for confirm), busy: "" | action
//   (its command is running), dryRun, needsConfirm: [action], confirmMs,
//   last: null | { action, argv, dryRun, ok, error } }
export function derive(input) {
  const detail = {
    pending: input.pending, busy: input.busy, dryRun: input.dryRun === true,
    needsConfirm: input.needsConfirm, last: input.last,
  };
  const tag = input.dryRun ? "dry" : "pwr"; // dry-run is visible on the bar itself

  if (input.pending) {
    const c = make("confirm", "warning", `${input.pending}?`, detail);
    // Cancel first, so the default (first focused) choice is the safe one.
    c.actions = [
      action("cancel", "cancel", true, { role: "dismiss" }),
      action("confirm", `${input.pending}: confirm`, true, { closes: true }),
    ];
    return c;
  }

  const failed = input.last && !input.last.ok && !input.busy;
  const c = input.busy ? make("running", "normal", "…", detail)
    : failed ? make("error", "notice", tag, Object.assign({}, detail, { error: `${input.last.action}: ${input.last.error}` }))
    : make("idle", "normal", tag, detail);
  c.actions = SESSION_ACTIONS.map((id) => {
    const confirm = input.needsConfirm.includes(id);
    return action(id, confirm ? `${id}…` : id, !input.busy, { closes: !confirm, reason: input.busy ? `${input.busy} is running` : "" });
  });
  return c;
}
