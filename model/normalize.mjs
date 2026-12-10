// Pure: raw service values (as the model reads them off Quickshell objects) →
// normalized, unit-consistent values. No Qt.* calls; loaded by QML and by node.
//
// Enum numbers are from the Quickshell 0.3.2 source (see architecture.md, API notes).

import { stepTarget } from "./levels.mjs";

export const UPOWER_STATES = [
  "Unknown", "Charging", "Discharging", "Empty",
  "FullyCharged", "PendingCharge", "PendingDischarge",
];
export const NM_DEVICE_TYPES = ["None", "Wifi", "Wired"];
export const NM_CONNECTION_STATES = ["Unknown", "Connecting", "Connected", "Disconnecting", "Disconnected"];
export const NM_CONNECTIVITY = ["Unknown", "None", "Portal", "Limited", "Full"];
export const NM_BACKENDS = ["None", "NetworkManager"];
// Quickshell 0.3.2 WifiSecurityType and ConnectionFailReason, in enum order (types file).
export const WIFI_SECURITY = ["Wpa3SuiteB192", "Sae", "Wpa2Eap", "Wpa2Psk", "WpaEap", "WpaPsk",
  "StaticWep", "DynamicWep", "Leap", "Owe", "Open", "Unknown"];
export const NM_FAIL_REASONS = ["Unknown", "NoSecrets", "WifiClientDisconnected", "WifiClientFailed",
  "WifiAuthTimeout", "WifiNetworkLost"];

// How a new network is joined: "open" (no password), "psk" / "sae" (one password, which
// WifiNetwork.connectWithPsk takes), "other" (enterprise, WEP: more than a password).
export function wifiAuth(security) {
  const s = enumName(WIFI_SECURITY, security);
  return s === "Open" || s === "Owe" ? "open" : s === "Wpa2Psk" || s === "WpaPsk" ? "psk" : s === "Sae" ? "sae" : "other";
}

// Why NetworkManager would refuse this password outright ("" = it wouldn't). It must be caught
// here: Quickshell only logs that refusal, so the dialog would wait for nothing. WPA takes 8 to
// 63 bytes or 64 hex digits; SAE takes anything.
export function pskProblem(auth, text) {
  if (text === "") return "enter the password";
  if (auth !== "psk" || /^[0-9a-fA-F]{64}$/.test(text)) return "";
  const n = encodeURIComponent(text).replace(/%../g, "x").length;   // UTF-8 bytes
  return n < 8 ? "a WPA password has at least 8 characters" : n > 63 ? "a WPA password has at most 63 characters" : "";
}

// What a failed join says in the dialog (NM_FAIL_REASONS by number).
export function joinFailText(reason) {
  return { NoSecrets: "wrong password", WifiAuthTimeout: "the access point did not answer",
    WifiNetworkLost: "the network went out of range" }[NM_FAIL_REASONS[reason]] ?? "could not connect, check the password";
}

function enumName(table, n) {
  return table[n] ?? "Unknown";
}

function positiveMinutes(seconds) {
  return typeof seconds === "number" && seconds > 0 ? Math.round(seconds / 60) : null;
}

// raw: { isLaptopBattery, percentage (0–1), state (int), timeToEmpty, timeToFull (s), onBattery }
export function normalizeBattery(raw) {
  const state = enumName(UPOWER_STATES, raw.state);
  const pct = typeof raw.percentage === "number" ? raw.percentage : 0;
  return {
    present: raw.isLaptopBattery === true,
    percent: Math.min(100, Math.max(0, Math.round(pct * 100))),
    onAC: raw.onBattery === false,
    upowerState: state,
    // UPower reports a bogus timeToEmpty while full on AC; only trust it when discharging.
    minutesToEmpty: state === "Discharging" ? positiveMinutes(raw.timeToEmpty) : null,
    minutesToFull: state === "Charging" ? positiveMinutes(raw.timeToFull) : null,
  };
}

// raw: { backend, wifiEnabled, connectivity, canCheckConnectivity, connectivityCheckEnabled,
//        devices: [{ type, name, state, connected, hasLink,
//                    networks: [{ name, connected, signalStrength, known, security, state }] }] }
// Also returns `networks`: every Wi-Fi network seen, one per name (the strongest), sorted
// connected first, then known, then by signal.
export function normalizeNetwork(raw) {
  const devices = (raw.devices ?? []).map((d) => {
    const type = enumName(NM_DEVICE_TYPES, d.type);
    const net = (d.networks ?? []).find((n) => n.connected) ?? null;
    return {
      kind: type === "Wifi" ? "wifi" : type === "Wired" ? "wired" : "other",
      interface: d.name ?? "",
      state: enumName(NM_CONNECTION_STATES, d.state),
      connected: d.connected === true,
      hasLink: d.hasLink === true,
      ssid: type === "Wifi" && net ? net.name : "",
      signal: type === "Wifi" && net && typeof net.signalStrength === "number"
        ? Math.round(net.signalStrength * 100) : null,
    };
  });
  const byName = new Map();
  for (const d of raw.devices ?? []) {
    if (enumName(NM_DEVICE_TYPES, d.type) !== "Wifi") continue;
    for (const n of d.networks ?? []) {
      if (!n.name) continue; // hidden networks have no SSID to show or pick
      const e = {
        name: n.name, connected: n.connected === true, known: n.known === true,
        signal: typeof n.signalStrength === "number" ? Math.round(n.signalStrength * 100) : null,
        secure: enumName(WIFI_SECURITY, n.security) !== "Open",
        auth: wifiAuth(n.security),
        state: enumName(NM_CONNECTION_STATES, n.state),
      };
      const old = byName.get(e.name);
      if (!old || e.connected || (!old.connected && (e.signal ?? 0) > (old.signal ?? 0))) byName.set(e.name, e);
    }
  }
  const networks = [...byName.values()].sort((a, b) =>
    (b.connected - a.connected) || (b.known - a.known) || ((b.signal ?? 0) - (a.signal ?? 0)));
  return {
    networks,
    backend: enumName(NM_BACKENDS, raw.backend),
    wifiEnabled: raw.wifiEnabled === true,
    connectivity: enumName(NM_CONNECTIVITY, raw.connectivity),
    connectivityChecked: raw.canCheckConnectivity === true && raw.connectivityCheckEnabled === true,
    devices,
  };
}

// Hyprland: positive ids are numbered workspaces; named (negative id) and special are not.
export function hyprWorkspaceIndex(id) {
  return Number.isInteger(id) && id > 0 ? id : null;
}

// ext-workspace: a leading integer in the name ("3", "3: www"), else the position of a
// match in config `workspaces.names`, else the first coordinate. Otherwise null (unmapped).
export function extWorkspaceIndex(name, coordinates, names) {
  const m = /^\s*(\d+)/.exec(name ?? "");
  if (m) {
    const n = parseInt(m[1], 10);
    if (n > 0) return n;
  }
  const at = (names ?? []).indexOf(name);
  if (at >= 0) return at + 1;
  if (Array.isArray(coordinates) && coordinates.length > 0 && coordinates[0] > 0) return coordinates[0];
  return null;
}

// ---- Stage 3a: controls

// power-profiles-daemon, as Quickshell's PowerProfile enum (powerprofiles.hpp, 0.3.2).
export const POWER_PROFILES = ["power-saver", "balanced", "performance"];

// A level step in whole percent, for volume and brightness. Clamped to [min, max], except
// that a step up never lowers a level already above max (PipeWire volume can exceed 100 %).
// Kept for its callers and tests; the rule itself is levels.mjs stepTarget().
export function stepPercent(current, delta, min = 0, max = 100) {
  return stepTarget(current, delta, { min, max });
}

// `wpctl get-volume <node>` → "Volume: 0.47" or "Volume: 0.47 [MUTED]".
export function parseWpctlVolume(text) {
  const m = /Volume:\s*([0-9.]+)(\s*\[MUTED\])?/.exec(text ?? "");
  if (!m) return null;
  return { percent: Math.round(parseFloat(m[1]) * 100), muted: !!m[2] };
}

// `wpctl inspect <node>` lists properties as `  * node.description = "Name"`.
export function parseWpctlDescription(text) {
  const m = /node\.description\s*=\s*"([^"]*)"/.exec(text ?? "");
  return m ? m[1] : "";
}

// `brightnessctl -m --class=backlight info` → "intel_backlight,backlight,1725,23%,7500".
// The percent is recomputed from raw/max (brightnessctl rounds its own).
export function parseBrightnessctl(text) {
  const line = (text ?? "").split("\n").find((l) => l.split(",").length >= 5);
  if (!line) return null;
  const [device, cls, raw, , max] = line.split(",");
  const r = parseInt(raw, 10), m = parseInt(max, 10);
  if (!device || cls !== "backlight" || !(m > 0) || !(r >= 0)) return null;
  return { device, percent: Math.round((r / m) * 100) };
}

// `hyprctl -j getoption general:layout` → {"option": "general:layout", "str": "dwindle", "set": true}
export function parseHyprLayout(text) {
  try {
    const o = JSON.parse(text);
    return typeof o.str === "string" && o.str !== "" ? o.str : null;
  } catch (e) {
    return null;
  }
}

// `hyprctl -j activeworkspace` → { id, name, tiledLayout, ... }
export function parseHyprActiveWorkspace(text) {
  try {
    const o = JSON.parse(text);
    if (!o || typeof o !== "object") return null;
    const id = Number.isInteger(o.id) ? o.id : null;
    const name = typeof o.name === "string" ? o.name : "";
    const layout = typeof o.tiledLayout === "string" && o.tiledLayout !== "" ? o.tiledLayout : null;
    return { id, name, layout };
  } catch (e) {
    return null;
  }
}

export const MANGO_LAYOUT_SYMBOLS = {
  T: "tile", S: "scroller", G: "grid", M: "monocle", K: "deck",
  CT: "center_tile", RT: "right_tile", VS: "vertical_scroller", VT: "vertical_tile",
  VG: "vertical_grid", VK: "vertical_deck", DW: "dwindle", F: "fair", VF: "vertical_fair",
};

// `mmsg get layouts` → { layouts: [{ symbol, name }] }
export function parseMangoLayouts(text) {
  try {
    const o = JSON.parse(text);
    if (!o || !Array.isArray(o.layouts)) return null;
    const out = {};
    for (const l of o.layouts) {
      if (l && typeof l.symbol === "string" && l.symbol !== "" && typeof l.name === "string" && l.name !== "") {
        out[l.symbol] = l.name;
      }
    }
    return out;
  } catch (e) {
    return null;
  }
}

// `mmsg get all-monitors` / `mmsg watch all-monitors` → { monitors: [{ name, active, layout_symbol, ... }] }
export function parseMangoLayout(text, symbolMap) {
  try {
    const o = JSON.parse(text);
    if (!o || !Array.isArray(o.monitors) || o.monitors.length === 0) return null;
    const m = o.monitors.find((x) => x && x.active === true) ?? o.monitors[0];
    if (!m || typeof m.layout_symbol !== "string" || m.layout_symbol === "") return null;
    const sym = m.layout_symbol;
    return (symbolMap && symbolMap[sym]) || MANGO_LAYOUT_SYMBOLS[sym] || sym;
  } catch (e) {
    return null;
  }
}

// `udevadm monitor --kernel --subsystem-match=backlight`: one line per uevent, e.g.
// "KERNEL[1234.567890] change   /devices/.../backlight/intel_backlight (backlight)".
export function isBacklightChange(line) {
  return /^KERNEL\[[^\]]*\]\s+change\s+\S+\s+\(backlight\)/.test(line ?? "");
}
