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
