import { test } from "node:test";
import assert from "node:assert/strict";
import {
  normalizeBattery, normalizeNetwork, hyprWorkspaceIndex, extWorkspaceIndex,
} from "../../model/normalize.mjs";

const bat = (o) => normalizeBattery({
  isLaptopBattery: true, percentage: 0.5, state: 2, timeToEmpty: 0, timeToFull: 0, onBattery: true, ...o,
});

test("UPower percentage 0–1 becomes an integer 0–100", () => {
  assert.equal(bat({ percentage: 1 }).percent, 100);
  assert.equal(bat({ percentage: 0 }).percent, 0);
  assert.equal(bat({ percentage: 0.875 }).percent, 88);
  assert.equal(bat({ percentage: 1.2 }).percent, 100); // clamped
});

test("time to empty only while discharging, time to full only while charging", () => {
  assert.equal(bat({ state: 2, timeToEmpty: 3600 }).minutesToEmpty, 60);
  assert.equal(bat({ state: 2, timeToEmpty: 0 }).minutesToEmpty, null);
  assert.equal(bat({ state: 1, timeToFull: 1800 }).minutesToFull, 30);
  assert.equal(bat({ state: 1, timeToEmpty: 999 }).minutesToEmpty, null);
});

test("the bogus timeToEmpty seen while full on AC is dropped", () => {
  const b = bat({ state: 4, percentage: 1, timeToEmpty: 1522799, onBattery: false });
  assert.equal(b.minutesToEmpty, null);
  assert.equal(b.minutesToFull, null);
  assert.equal(b.upowerState, "FullyCharged");
  assert.equal(b.onAC, true);
});

test("battery presence and unknown state numbers", () => {
  assert.equal(bat({ isLaptopBattery: false }).present, false);
  assert.equal(bat({ state: 42 }).upowerState, "Unknown");
});

test("Wi-Fi signal is scaled to 0–100 and the SSID comes from the connected network", () => {
  const n = normalizeNetwork({
    backend: 1, wifiEnabled: true, connectivity: 4, canCheckConnectivity: true, connectivityCheckEnabled: true,
    devices: [
      { type: 1, name: "wlan0", state: 2, connected: true, networks: [
        { name: "other", connected: false, signalStrength: 0.9 },
        { name: "home", connected: true, signalStrength: 0.734 },
      ] },
      { type: 2, name: "eth0", state: 4, connected: false, hasLink: false },
      { type: 0, name: "lo", state: 0, connected: false },
    ],
  });
  assert.equal(n.backend, "NetworkManager");
  assert.equal(n.connectivity, "Full");
  assert.equal(n.connectivityChecked, true);
  assert.deepEqual(n.devices.map((d) => d.kind), ["wifi", "wired", "other"]);
  assert.equal(n.devices[0].ssid, "home");
  assert.equal(n.devices[0].signal, 73);
  assert.equal(n.devices[1].signal, null);
  assert.equal(n.devices[1].state, "Disconnected");
});

test("connectivity is unchecked unless NM can check and checking is enabled", () => {
  const base = { backend: 1, devices: [], connectivity: 0 };
  assert.equal(normalizeNetwork({ ...base, canCheckConnectivity: true, connectivityCheckEnabled: false }).connectivityChecked, false);
  assert.equal(normalizeNetwork({ ...base, canCheckConnectivity: false, connectivityCheckEnabled: true }).connectivityChecked, false);
});

test("Hyprland index: positive ids only", () => {
  assert.equal(hyprWorkspaceIndex(3), 3);
  assert.equal(hyprWorkspaceIndex(-98), null); // special
  assert.equal(hyprWorkspaceIndex(-1337), null); // named
  assert.equal(hyprWorkspaceIndex(0), null);
});

test("ext-workspace index: leading integer, then config names, then coordinates", () => {
  assert.equal(extWorkspaceIndex("3", [], []), 3);
  assert.equal(extWorkspaceIndex("3: www", [], []), 3);
  assert.equal(extWorkspaceIndex("web", [], ["mail", "web"]), 2);
  assert.equal(extWorkspaceIndex("web", [5], []), 5);
  assert.equal(extWorkspaceIndex("foo", [], []), null);
  assert.equal(extWorkspaceIndex("0", [], []), null);
});

// ---- Stage 3a
import { stepPercent, parseWpctlVolume, parseWpctlDescription, parseBrightnessctl, isBacklightChange } from "../../model/normalize.mjs";

test("stepPercent: clamps, keeps a level above max on a step up, floors at min", () => {
  assert.equal(stepPercent(47, 5), 52);
  assert.equal(stepPercent(98, 5), 100);
  assert.equal(stepPercent(3, -5), 0);
  assert.equal(stepPercent(3, -5, 1), 1);           // brightness floor
  assert.equal(stepPercent(130, 5), 130);           // PipeWire volume over 100 % isn't cut by a step up
  assert.equal(stepPercent(130, -5), 100);          // a step down brings it into range
  assert.equal(stepPercent(47.4, 0), 47);
});

test("wpctl output", () => {
  assert.deepEqual(parseWpctlVolume("Volume: 0.47\n"), { percent: 47, muted: false });
  assert.deepEqual(parseWpctlVolume("Volume: 0.40 [MUTED]\n"), { percent: 40, muted: true });
  assert.deepEqual(parseWpctlVolume("Volume: 1.50"), { percent: 150, muted: false });
  assert.equal(parseWpctlVolume("Translate ID error"), null);
  assert.equal(parseWpctlDescription('id 42, type PipeWire:Interface:Node\n  * node.description = "Built-in Audio Analog Stereo"\n'), "Built-in Audio Analog Stereo");
  assert.equal(parseWpctlDescription("nothing"), "");
});

test("brightnessctl -m output (seen on the Inspiron) and uevent lines", () => {
  assert.deepEqual(parseBrightnessctl("intel_backlight,backlight,1725,23%,7500\n"), { device: "intel_backlight", percent: 23 });
  assert.deepEqual(parseBrightnessctl("stub,backlight,1,1%,100"), { device: "stub", percent: 1 });
  assert.equal(parseBrightnessctl(""), null);
  assert.equal(parseBrightnessctl("input0::capslock,leds,0,0%,1"), null);
  assert.equal(isBacklightChange("KERNEL[5123.456789] change   /devices/pci0000:00/0000:00:02.0/drm/card1/card1-eDP-1/intel_backlight (backlight)"), true);
  assert.equal(isBacklightChange("monitor will print the received events for:"), false);
  assert.equal(isBacklightChange("KERNEL[1.0] add      /devices/x (backlight)"), false);
});
