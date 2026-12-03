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
// Quickshell 0.3.2 WifiSecurityType and ConnectionFailReason, in enum order (types file).
export const WIFI_SECURITY = ["Wpa3SuiteB192", "Sae", "Wpa2Eap", "Wpa2Psk", "WpaEap", "WpaPsk",
  "StaticWep", "DynamicWep", "Leap", "Owe", "Open", "Unknown"];
export const NM_FAIL_REASONS = ["Unknown", "NoSecrets", "WifiClientDisconnected", "WifiClientFailed",
  "WifiAuthTimeout", "WifiNetworkLost"];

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
export function stepPercent(current, delta, min = 0, max = 100) {
  const cur = Math.round(current);
  if (delta > 0 && cur >= max) return cur;
  return Math.min(max, Math.max(min, cur + delta));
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

// `udevadm monitor --kernel --subsystem-match=backlight`: one line per uevent, e.g.
// "KERNEL[1234.567890] change   /devices/.../backlight/intel_backlight (backlight)".
export function isBacklightChange(line) {
  return /^KERNEL\[[^\]]*\]\s+change\s+\S+\s+\(backlight\)/.test(line ?? "");
}

// ---- Stage 3b: removable storage
// `lsblk -J -o NAME,PATH,LABEL,SIZE,RM,HOTPLUG,TYPE,FSTYPE,MOUNTPOINTS,MODEL` → the
// filesystems on removable or hot-plugged disks (USB sticks, SD cards), never internal ones.
// A LUKS partition is one entry with encrypted: true; unlocked when it has a crypt child,
// whose filesystem and mountpoint are reported (the mapper path is what gets mounted).
export function parseLsblk(text) {
  let tree;
  try {
    tree = JSON.parse(text).blockdevices ?? [];
  } catch (e) {
    return null;
  }
  const mp = (d) => (d.mountpoints ?? []).find((m) => m) ?? "";
  const out = [];
  for (const disk of tree) {
    if (disk.type !== "disk" || !(disk.rm || disk.hotplug)) continue;
    const parts = (disk.children ?? []).filter((p) => p.type === "part");
    for (const p of parts.length ? parts : [disk]) {
      const encrypted = p.fstype === "crypto_LUKS";
      const inner = encrypted ? (p.children ?? []).find((c) => c.type === "crypt") ?? null : null;
      const fs = encrypted ? inner : p;
      if (!encrypted && !p.fstype) continue; // no filesystem: nothing to mount
      out.push({
        path: p.path, disk: disk.path, label: p.label || disk.model || p.name, size: p.size ?? "",
        encrypted, unlocked: encrypted ? inner !== null : null,
        fsPath: fs ? fs.path : null, fstype: fs ? fs.fstype ?? "" : "", mountpoint: fs ? mp(fs) : "",
      });
    }
  }
  return out;
}
