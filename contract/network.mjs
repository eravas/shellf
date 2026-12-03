import { make, loading, errorState, unavailable } from "./shape.mjs";

// Connectivity of a connected device, from NM's global Connectivity value.
const ONLINE = { Full: "online", Limited: "limited", Portal: "portal", None: "offline", Unknown: "online" };

// input: { status: "loading" | "ready" | "error", error, ...normalizeNetwork() fields }
export function derive(input) {
  if (!input || input.status === "loading") return loading();
  if (input.status === "error") return errorState(input.error);
  if (input.backend !== "NetworkManager") return unavailable("no NetworkManager backend");

  const devs = input.devices.filter((d) => d.kind === "wifi" || d.kind === "wired");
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
  const wiredLink = devs.some((d) => d.kind === "wired" && d.hasLink);
  if (!input.wifiEnabled && !wiredLink) {
    return make("radioOff", "notice", "wifi off", Object.assign({}, base, { kind: "none", interface: "", ssid: "", signal: null }));
  }
  return make("offline", "warning", "offline", Object.assign({}, base, { kind: "none", interface: "", ssid: "", signal: null }));
}
