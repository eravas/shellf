import { make, action, loading, errorState, validate as exact } from "./shape.mjs";

// input (PolkitModel.value):
//   { status: "off" | "loading" | "ready" | "error", error,
//     request: null | { actionId, message, iconName, prompt, echo, responseRequired,
//                       info, infoIsError, failures, checking, startedAt, timeoutMs },
//     last: null | { actionId, outcome, at, detail },
//     dropped: requests cancelled because a second one arrived while they were open }
// outcome: authorized | cancelled (by the user) | timeout | withdrawn (by the requester or
// polkitd) | error (the helper failed before a password was sent)
//
// States: off, loading, error (no agent: prompts fail), idle, and while a request is open:
// waiting (no prompt yet), prompt, retry (a password was wrong), checking (PAM is deciding).
export const REQUEST_STATES = ["waiting", "prompt", "retry", "checking"];

export function derive(input) {
  if (!input || input.status === "loading") return loading(empty());
  const last = Object.assign(lastFields(input.last), { dropped: input.dropped ?? 0 });
  if (input.status === "off") return make("off", "normal", "off", empty(last));
  // Without a registered agent every authorization that needs a password fails, so this is
  // louder than a component that merely can't show something.
  if (input.status === "error") {
    const c = errorState(input.error, empty(last));
    c.level = "warning";
    return c;
  }
  const r = input.request;
  if (!r) return make("idle", "normal", "ok", empty(last));

  const state = r.checking ? "checking" : !r.responseRequired ? "waiting" : r.failures > 0 ? "retry" : "prompt";
  const c = make(state, state === "retry" ? "warning" : "notice", state === "retry" ? "retry" : state === "checking" ? "…" : "auth",
    Object.assign(empty(last), {
      actionId: r.actionId ?? "",
      message: r.message ?? "",
      iconName: r.iconName ?? "",
      prompt: r.prompt || "Password:",
      echo: !!r.echo,
      info: r.info ?? "",
      infoIsError: !!r.infoIsError,
      failures: r.failures ?? 0,
      startedAt: r.startedAt ?? 0,
      timeoutMs: r.timeoutMs ?? 0,
    }));
  // cancel first: a popover focuses the first button, and that must be the safe one.
  c.actions = [
    action("cancel", "cancel", true, { role: "dismiss", closes: true }),
    action("submit", "authenticate", state === "prompt" || state === "retry",
      Object.assign({ hidden: true }, state === "prompt" || state === "retry" ? {} : { reason: state === "checking" ? "checking" : "no prompt yet" })),
  ];
  return c;
}

// invoke() check for this contract. submit carries the typed response, which never appears
// in the returned reason (reasons are logged).
export function validate(c, id, arg) {
  if (id !== "submit") return exact("polkit", c, id, arg);
  const a = (c.actions ?? []).find((x) => x.id === id);
  if (!a) return `polkit has no action "${id}"`;
  if (!a.enabled) return `polkit action "${id}" is disabled${a.reason ? `: ${a.reason}` : ""}`;
  if (!(arg && typeof arg === "object" && !Array.isArray(arg) && typeof arg.response === "string" && arg.response.length <= 4096)) {
    return "submit needs a response string";
  }
  return "";
}

function lastFields(l) {
  return l ? { last: l.outcome, lastAction: l.actionId ?? "", lastAt: l.at ?? 0, lastDetail: l.detail ?? "" }
    : { last: "", lastAction: "", lastAt: 0, lastDetail: "" };
}

function empty(extra = {}) {
  return Object.assign({ actionId: "", message: "", iconName: "", prompt: "", echo: false, info: "", infoIsError: false,
    failures: 0, startedAt: 0, timeoutMs: 0, dropped: 0 }, extra);
}
