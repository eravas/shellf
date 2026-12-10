import { make, loading, errorState, unavailable, action, validate as exact } from "./shape.mjs";

// Connectivity of a connected device, from NM's global Connectivity value.
const ONLINE = { Full: "online", Limited: "limited", Portal: "portal", None: "offline", Unknown: "online" };

const MAX_LISTED = 10;

// input: { status: "loading" | "ready" | "error", error, ...normalizeNetwork() fields,
//          terminal: "loading" | "ok" | "absent" (for the nmtui hand-off), lastError, last,
//          joining: { name, state: "prompt" | "checking" | "retry", error, tries } | null }
export function derive(input) {
  const c = status(input);
  if (!input || input.status !== "ready" || input.backend !== "NetworkManager") return c;
  return withWifi(c, input);
}

// The Wi-Fi part (Stage 3b). Known networks connect directly (NetworkManager's saved
// settings). `join` connects a new one: an open network at once, a WPA one through the password
// dialog (detail.join, joinSubmit, joinCancel). Enterprise and WEP need more than a password, so
// `setup` hands those to nmtui in a terminal.
function withWifi(c, input) {
  const devs = input.devices ?? [];
  const wifi = devs.some((d) => d.kind === "wifi");
  const nets = (input.networks ?? []).slice(0, MAX_LISTED);
  const term = input.terminal === "ok";
  const termWhy = input.terminal === "absent" ? "no terminal (apps.terminal) found" : input.terminal === "loading" ? "checking for a terminal" : "";
  c.detail = Object.assign({}, c.detail, {
    wifiEnabled: input.wifiEnabled, networks: nets, lastError: input.lastError ?? "", last: input.last ?? null,
    join: input.joining ?? null,
  });
  if (input.lastError && c.level === "normal") c.level = "notice";
  const acts = [];
  if (wifi) {
    acts.push(action("toggleWifi", input.wifiEnabled ? "Wi-Fi off" : "Wi-Fi on", true));
    if (input.wifiEnabled) {
      // Scan while a popover shows the list; hidden from buttons (roles open/dismiss).
      acts.push(action("scan", "scan", true, { arg: { on: true }, role: "open", hidden: true }));
      acts.push(action("scan", "stop scan", true, { arg: { on: false }, role: "dismiss", hidden: true }));
      for (const n of nets) {
        const sig = n.signal == null ? "" : ` ${n.signal}%`;
        const busy = n.state === "Connecting" || n.state === "Disconnecting";
        if (n.connected) acts.push(action("disconnect", `disconnect ${n.name}`, !busy, { arg: { name: n.name }, reason: busy ? n.state.toLowerCase() : "" }));
        else if (n.known) acts.push(action("connect", `${n.name}${sig}`, !busy, { arg: { name: n.name }, reason: busy ? n.state.toLowerCase() : "" }));
        else if (n.auth !== "other") acts.push(action("join", `${n.name}${sig}${n.auth === "open" ? " (new, open)" : " (new)"}`, !busy, { arg: { name: n.name }, reason: busy ? n.state.toLowerCase() : "" }));
        else acts.push(action("setup", `${n.name}${sig} (new, nmtui)`, term, { arg: { name: n.name }, closes: true, reason: termWhy }));
      }
    }
  }
  acts.push(action("nmtui", "nmtui", term, { closes: true, reason: termWhy }));
  const j = input.joining;
  if (j) {
    const checking = j.state === "checking";
    acts.push(action("joinSubmit", "connect", !checking, { arg: { name: j.name }, hidden: true, reason: checking ? "connecting" : "" }));
    acts.push(action("joinCancel", "cancel", true, { arg: { name: j.name }, hidden: true }));
  }
  c.actions = acts;
  return c;
}

// invoke() check: joinSubmit carries the password (free text, never echoed in a reason);
// everything else must match a listed action exactly (shape.validate).
export function validate(c, id, arg) {
  if (id !== "joinSubmit") return exact("network", c, id, arg);
  const a = (c.actions ?? []).find((x) => x.id === id);
  if (!a) return "network has no password prompt open";
  if (!a.enabled) return `network joinSubmit is disabled: ${a.reason}`;
  if (!(arg && arg.name === a.arg.name)) return "joinSubmit is for the network whose prompt is open";
  if (!(typeof arg.password === "string" && arg.password.length > 0 && arg.password.length <= 1024)) return "joinSubmit needs a password";
  return "";
}

function status(input) {
  if (!input || input.status === "loading") return loading();
  if (input.status === "error") return errorState(input.error);
  if (input.backend !== "NetworkManager") return unavailable("no NetworkManager backend");

  const devs = (input.devices ?? []).filter((d) => d.kind === "wifi" || d.kind === "wired");
  if (devs.length === 0) return make("absent", "notice", "no net", { kind: "none" });

  const base = { connectivity: input.connectivity, connectivityChecked: input.connectivityChecked };
  // No PrimaryConnection in Quickshell: a connected wired device beats Wi-Fi.
  const dev = devs.find((d) => d.kind === "wired" && d.connected) ?? devs.find((d) => d.kind === "wifi" && d.connected);
  if (dev) {
    const state = ONLINE[input.connectivity] ?? "online";
    const detail = Object.assign({}, base, { kind: dev.kind, interface: dev.interface, ssid: dev.ssid, signal: dev.signal });
    const label = state === "offline" ? "offline" : dev.kind === "wifi" ? (dev.ssid || "wifi") : "wired";
    return make(state, state === "online" ? "normal" : "warning", label, detail);
  }

  const connecting = devs.find((d) => d.state === "Connecting");
  if (connecting) {
    return make("connecting", "notice", "…", Object.assign({}, base, { kind: connecting.kind, interface: connecting.interface, ssid: "", signal: null }));
  }
  const hasWifi = devs.some((d) => d.kind === "wifi");
  const wiredLink = devs.some((d) => d.kind === "wired" && d.hasLink);
  if (hasWifi && !input.wifiEnabled && !wiredLink) {
    return make("radioOff", "notice", "wifi off", Object.assign({}, base, { kind: "none", interface: "", ssid: "", signal: null }));
  }
  return make("offline", "warning", "offline", Object.assign({}, base, { kind: "none", interface: "", ssid: "", signal: null }));
}
