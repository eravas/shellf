import { make, loading, errorState, unavailable, action, validate as exact } from "./shape.mjs";
import { humanSize } from "../model/udisks.mjs";

// input (StorageModel.value):
//   { status: "off" | "loading" | "ready" | "unavailable" | "error", error,
//     volumes: udisks.mjs volumes(), busy: key | "", busyAction, lastError: { key, action, reason } | null,
//     unlock: { key, state: "prompt" | "checking" | "retry", error } | null,
//     monitor: "off" | "starting" | "ok" | "restarting" | "absent", monitorError, automount, opener }
// One entry per removable volume (a filesystem, or a LUKS container with what it opens):
// detail.volumes for the bar's device objects, detail.sections + section-tagged actions for
// the popover, detail.unlock for the passphrase dialog. A monitor that is down doesn't hide
// anything; it shows (level notice) until it is back.
export function derive(input) {
  if (!input || input.status === "loading") return loading(empty());
  if (input.status === "off") return make("off", "normal", "off", empty({ monitor: "off" }));
  if (input.status === "unavailable") return unavailable(input.error, empty());
  if (input.status === "error") return errorState(input.error, empty(monitorOf(input)));

  const vols = (input.volumes ?? []).map((v) => Object.assign({}, v, {
    sizeText: humanSize(v.size),
    status: statusOf(v),
    busy: input.busy === v.key ? input.busyAction : "",
    error: input.lastError && input.lastError.key === v.key ? `${input.lastError.action}: ${input.lastError.reason}` : "",
  }));
  const lastError = input.lastError ? `${input.lastError.action}: ${input.lastError.reason}` : "";
  const monitorDown = input.monitor === "restarting" || input.monitor === "absent";
  const unlock = input.unlock && vols.some((v) => v.key === input.unlock.key) ? input.unlock : null;
  const detail = Object.assign({
    volumes: vols, count: vols.length, busy: input.busy ?? "", lastError, unlock,
    automount: !!input.automount,
    sections: vols.map((v) => ({
      key: v.key, title: [v.label, v.sizeText].filter((s) => s).join(" · ") + (v.encrypted ? " (LUKS)" : ""),
      body: [v.status, v.busy ? `${v.busy}…` : "", v.error].filter((s) => s).join("\n"),
      level: v.error ? "notice" : "normal",
    })),
  }, monitorOf(input));
  const state = vols.length === 0 ? "empty" : "ok";
  const level = lastError || monitorDown ? "notice" : "normal";
  const label = vols.length === 0 ? "0" : String(vols.length);
  const c = make(state, level, label, detail);

  const busy = !!input.busy;
  const why = busy ? `busy: ${input.busyAction} ${input.busy}` : "";
  const acts = [];
  for (const v of vols) {
    const s = v.key, arg = { key: v.key };
    if (v.encrypted && !v.unlocked) {
      acts.push(action("unlock", "unlock…", !busy, { arg, section: s, reason: why }));
    } else if (v.mountpoints.length) {
      acts.push(action("open", "open", input.opener === "ok", { arg, section: s, closes: true,
        reason: input.opener === "ok" ? "" : input.opener === "loading" ? "checking for xdg-open" : "xdg-open is not installed" }));
      acts.push(action("unmount", "unmount", !busy, { arg, section: s, reason: why }));
    } else if (v.fsObject) {
      acts.push(action("mount", "mount", !busy, { arg, section: s, reason: why }));
    }
    if (v.encrypted && v.unlocked) acts.push(action("lock", "lock", !busy, { arg, section: s, reason: why }));
    acts.push(action("remove", "safely remove", !busy, { arg, section: s, reason: why }));
  }
  if (unlock) {
    const k = { key: unlock.key };
    acts.push(action("unlockSubmit", "unlock", !busy && unlock.state !== "checking", { arg: k, hidden: true,
      reason: unlock.state === "checking" ? "checking the passphrase" : why }));
    acts.push(action("unlockCancel", "cancel", true, { arg: k, hidden: true }));
  }
  c.actions = acts;
  return c;
}

function statusOf(v) {
  if (v.encrypted && !v.unlocked) return "locked";
  const where = v.mountpoints.length ? `mounted at ${v.mountpoints[0]}` : "not mounted";
  return v.encrypted ? `unlocked, ${where}` : where;
}

function monitorOf(input) {
  return { monitor: input.monitor ?? "starting", monitorError: input.monitorError ?? "" };
}

function empty(extra = {}) {
  return Object.assign({ volumes: [], count: 0, busy: "", lastError: "", unlock: null, automount: false, sections: [],
    monitor: "starting", monitorError: "" }, extra);
}

// invoke() check: unlockSubmit carries the passphrase (free text, never echoed in a reason);
// everything else must match a listed action exactly (shape.validate).
export function validate(c, id, arg) {
  if (id !== "unlockSubmit") return exact("storage", c, id, arg);
  const a = (c.actions ?? []).find((x) => x.id === id);
  if (!a) return "storage has no unlock prompt open";
  if (!a.enabled) return `storage unlock is disabled: ${a.reason}`;
  if (!(arg && typeof arg.key === "string" && arg.key === a.arg.key)) return "unlockSubmit is for the volume whose prompt is open";
  if (!(typeof arg.passphrase === "string" && arg.passphrase.length > 0 && arg.passphrase.length <= 4096)) return "unlockSubmit needs a passphrase";
  return "";
}
