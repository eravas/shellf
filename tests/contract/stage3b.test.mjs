import { test } from "node:test";
import assert from "node:assert/strict";
import { validate } from "../../contract/shape.mjs";
import * as network from "../../contract/network.mjs";
import * as bluetooth from "../../contract/bluetooth.mjs";
import * as storage from "../../contract/storage.mjs";
import * as layout from "../../contract/layout.mjs";
import * as launcher from "../../contract/launcher.mjs";
import { normalizeNetwork, parseLsblk, parseHyprLayout } from "../../model/normalize.mjs";

const ids = (c) => c.actions.map((a) => a.id + (a.arg ? JSON.stringify(a.arg) : "") + (a.enabled ? "" : "-"));

// ---- network
// Raw as NetworkModel reads it: enums as numbers (security 3 = Wpa2Psk, 10 = Open; state 2 = Connected).
const raw = (o = {}) => Object.assign({
  backend: 1, wifiEnabled: true, connectivity: 4, canCheckConnectivity: true, connectivityCheckEnabled: true,
  devices: [{ type: 1, name: "wlp1s0", state: 2, connected: true, hasLink: false, networks: [
    { name: "Home", connected: true, signalStrength: 0.63, known: true, security: 3, state: 2 },
    { name: "Cafe", connected: false, signalStrength: 0.80, known: false, security: 10, state: 4 },
    { name: "Office", connected: false, signalStrength: 0.40, known: true, security: 3, state: 4 },
    { name: "Office", connected: false, signalStrength: 0.55, known: true, security: 3, state: 4 }, // second AP
    { name: "Neighbour", connected: false, signalStrength: 0.30, known: false, security: 3, state: 4 },
    { name: "", connected: false, signalStrength: 0.9, known: false, security: 3, state: 4 }, // hidden
  ] }],
}, o);
const net = (o, extra) => Object.assign({ status: "ready", terminal: "ok", lastError: "", last: null }, normalizeNetwork(raw(o)), extra);

test("network: Wi-Fi list is one entry per SSID, connected, known, then signal; hidden dropped", () => {
  const n = normalizeNetwork(raw()).networks;
  assert.deepEqual(n.map((x) => x.name), ["Home", "Office", "Cafe", "Neighbour"]);
  assert.equal(n[1].signal, 55); // strongest AP of the two
  assert.equal(n[2].secure, false);
});

test("network: connect known, hand off new, disconnect current, toggle, scan while open", () => {
  const c = network.derive(net());
  assert.equal(c.state, "online");
  assert.equal(c.label, "Home");
  assert.deepEqual(ids(c), ["toggleWifi", 'scan{"on":true}', 'scan{"on":false}', 'disconnect{"name":"Home"}',
    'connect{"name":"Office"}', 'setup{"name":"Cafe"}', 'setup{"name":"Neighbour"}', "nmtui"]);
  const scanOn = c.actions[1];
  assert.equal(scanOn.role, "open");
  assert.equal(scanOn.hidden, true);
  assert.equal(c.actions[2].role, "dismiss");
  assert.match(c.actions[5].label, /Cafe 80% \(new, open\)/);
  assert.equal(c.actions[5].closes, true);
  assert.match(validate("network", c, "connect", { name: "Cafe" }), /does not take/); // unknown: no direct connect
  assert.equal(c.detail.networks.length, 4);
});

test("network: Wi-Fi off lists no networks; no terminal disables the hand-offs", () => {
  const off = network.derive(net({ wifiEnabled: false }));
  assert.deepEqual(ids(off), ["toggleWifi", "nmtui"]);
  assert.equal(off.actions[0].label, "Wi-Fi on");
  const noTerm = network.derive(net({}, { terminal: "absent" }));
  const setup = noTerm.actions.find((a) => a.id === "setup");
  assert.equal(setup.enabled, false);
  assert.match(setup.reason, /no terminal/);
  assert.equal(network.derive(net({}, { lastError: "connect Office: NoSecrets" })).level, "notice");
});

test("network: no actions while loading, without NM, or in error", () => {
  assert.deepEqual(network.derive({ status: "loading" }).actions, []);
  assert.deepEqual(network.derive({ status: "error", error: "x" }).actions, []);
  assert.deepEqual(network.derive(net({ backend: 0 })).actions, []);
});

// ---- bluetooth
const bt = (o = {}) => Object.assign({ status: "ready", enabled: true, adapterState: "Enabled", pairTool: "ok", pairToolName: "bluetoothctl",
  lastError: "", last: null, devices: [
    { address: "AA", name: "Buds", paired: true, connected: true, state: "Connected", battery: 80 },
    { address: "BB", name: "Mouse", paired: true, connected: false, state: "Disconnected", battery: null },
    { address: "CC", name: "Stranger", paired: false, connected: false, state: "Disconnected", battery: null },
  ] }, o);

test("bluetooth: states and labels", () => {
  assert.equal(bluetooth.derive({ status: "loading" }).state, "loading");
  const u = bluetooth.derive({ status: "unavailable", error: "BlueZ (bluetooth.service) is not running" });
  assert.equal(u.state, "unavailable");
  assert.match(u.detail.error, /BlueZ/);
  assert.equal(bluetooth.derive({ status: "absent" }).state, "absent");
  const c = bluetooth.derive(bt());
  assert.equal(c.state, "connected");
  assert.equal(c.label, "Buds");
  assert.equal(c.detail.devices.length, 2); // paired only
  assert.equal(bluetooth.derive(bt({ enabled: false, adapterState: "Disabled" })).state, "off");
  assert.equal(bluetooth.derive(bt({ adapterState: "Blocked", enabled: false })).state, "blocked");
});

test("bluetooth: power, paired connect/disconnect, pairing hands off", () => {
  const c = bluetooth.derive(bt());
  assert.deepEqual(ids(c), ["togglePower", 'disconnect{"address":"AA"}', 'connect{"address":"BB"}', "pair"]);
  assert.match(c.actions[1].label, /Buds 80%/);
  assert.equal(c.actions[3].closes, true);
  const off = bluetooth.derive(bt({ enabled: false, adapterState: "Disabled" }));
  assert.deepEqual(ids(off), ["togglePower", "pair"]);
  assert.equal(off.actions[0].label, "turn on");
  const blocked = bluetooth.derive(bt({ adapterState: "Blocked", enabled: false }));
  assert.match(blocked.actions[0].reason, /rfkill/);
  const moving = bluetooth.derive(bt({ devices: [{ address: "BB", name: "Mouse", paired: true, connected: false, state: "Connecting", battery: null }] }));
  assert.equal(moving.actions[1].enabled, false);
  assert.equal(bluetooth.derive(bt({ pairTool: "absent" })).actions.at(-1).enabled, false);
});

// ---- storage
const lsblk = JSON.stringify({ blockdevices: [
  { name: "sda", path: "/dev/sda", type: "disk", rm: false, hotplug: false, children: [
    { name: "sda1", path: "/dev/sda1", type: "part", fstype: "vfat", mountpoints: ["/boot"] }] },
  { name: "sdb", path: "/dev/sdb", type: "disk", rm: true, hotplug: true, model: "Stick", size: "14.9G", children: [
    { name: "sdb1", path: "/dev/sdb1", type: "part", fstype: "vfat", label: "PHOTOS", size: "14.9G", mountpoints: [null] }] },
  { name: "sdc", path: "/dev/sdc", type: "disk", rm: false, hotplug: true, model: "Safe", size: "1T", children: [
    { name: "sdc1", path: "/dev/sdc1", type: "part", fstype: "crypto_LUKS", size: "1T", mountpoints: [null], children: [
      { name: "luks-1", path: "/dev/mapper/luks-1", type: "crypt", fstype: "ext4", mountpoints: ["/run/media/me/Safe"] }] }] },
  { name: "sdd", path: "/dev/sdd", type: "disk", rm: true, hotplug: true, model: "Locked", size: "32G", children: [
    { name: "sdd1", path: "/dev/sdd1", type: "part", fstype: "crypto_LUKS", size: "32G", mountpoints: [null] }] },
] });

test("storage: lsblk → removable filesystems only; LUKS locked/unlocked", () => {
  const d = parseLsblk(lsblk);
  assert.deepEqual(d.map((x) => x.path), ["/dev/sdb1", "/dev/sdc1", "/dev/sdd1"]); // never the internal sda
  assert.equal(d[0].label, "PHOTOS");
  assert.equal(d[0].mountpoint, "");
  assert.deepEqual([d[1].encrypted, d[1].unlocked, d[1].fsPath, d[1].mountpoint], [true, true, "/dev/mapper/luks-1", "/run/media/me/Safe"]);
  assert.deepEqual([d[2].encrypted, d[2].unlocked, d[2].fsPath], [true, false, null]);
  assert.equal(parseLsblk("not json"), null);
  assert.deepEqual(parseLsblk('{"blockdevices": []}'), []);
});

test("storage: actions per device; LUKS look different; one eject per disk", () => {
  const c = storage.derive({ status: "ready", devices: parseLsblk(lsblk), terminal: "ok", busy: "", lastError: "" });
  assert.equal(c.label, "3🔒");
  assert.deepEqual(ids(c), ['mount{"path":"/dev/sdb1"}', 'eject{"path":"/dev/sdb"}', 'open{"path":"/dev/sdc1"}', 'unmount{"path":"/dev/sdc1"}',
    'unlock{"path":"/dev/sdd1"}', 'eject{"path":"/dev/sdd"}']);
  assert.match(c.actions[2].label, /\(LUKS\)/);
  assert.match(c.actions[4].label, /unlock… .*\(LUKS\)/);
  const busy = storage.derive({ status: "ready", devices: parseLsblk(lsblk), terminal: "ok", busy: "/dev/sdb1", lastError: "" });
  assert.equal(busy.actions[0].enabled, false);
  assert.equal(storage.derive({ status: "ready", devices: [], terminal: "ok", busy: "", lastError: "" }).state, "empty");
  assert.equal(storage.derive({ status: "unavailable", error: "lsblk is not installed" }).state, "unavailable");
});

// ---- layout, launcher
test("layout: click switches to the next in the cycle; Hyprland-only", () => {
  const cfg = { cycle: ["dwindle", "scrolling"] };
  const c = layout.derive({ status: "ready", layout: "dwindle", lastError: "" }, cfg);
  assert.equal(c.label, "dwindle");
  assert.deepEqual(ids(c), ['setLayout{"layout":"dwindle"}-', 'setLayout{"layout":"scrolling"}']);
  assert.equal(c.actions.find((a) => a.role === "primary").arg.layout, "scrolling");
  assert.equal(layout.derive({ status: "unavailable", error: "layout switching is Hyprland-only for now" }, cfg).state, "unavailable");
  // A layout outside the cycle (set elsewhere): the first in the cycle is next.
  assert.equal(layout.derive({ status: "ready", layout: "master" }, cfg).actions.find((a) => a.role === "primary").arg.layout, "dwindle");
  assert.equal(parseHyprLayout('{"option": "general:layout", "str": "dwindle", "set": true }'), "dwindle");
  assert.equal(parseHyprLayout("no such option"), null);
});

test("launcher: click runs it; missing → unavailable", () => {
  const c = launcher.derive({ status: "ok", name: "fuzzel" });
  assert.equal(c.actions[0].role, "primary");
  assert.equal(launcher.derive({ status: "absent", name: "fuzzel" }).state, "unavailable");
});
