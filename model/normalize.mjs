// Pure: raw service values (as the model reads them off Quickshell objects) →
// normalized, unit-consistent values. No Qt.* calls; loaded by QML and by node.
//
// Enum numbers are from the Quickshell 0.3.2 source (see architecture.md, API notes).

export const UPOWER_STATES = [
  "Unknown", "Charging", "Discharging", "Empty",
  "FullyCharged", "PendingCharge", "PendingDischarge",
];
export const NM_DEVICE_TYPES = ["None", "Wifi", "Wired"];
export const NM_CONNECTION_STATES = ["Unknown", "Connecting", "Connected", "Disconnecting", "Disconnected"];
export const NM_CONNECTIVITY = ["Unknown", "None", "Portal", "Limited", "Full"];
export const NM_BACKENDS = ["None", "NetworkManager"];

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
//        devices: [{ type, name, state, connected, hasLink, networks: [{ name, connected, signalStrength }] }] }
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
  return {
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
