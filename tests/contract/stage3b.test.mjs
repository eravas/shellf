import { test } from "node:test";
import assert from "node:assert/strict";
import { validate } from "../../contract/shape.mjs";
import * as network from "../../contract/network.mjs";
import * as bluetooth from "../../contract/bluetooth.mjs";
import * as layout from "../../contract/layout.mjs";
import { normalizeNetwork, pskProblem, joinFailText, wifiAuth, parseHyprLayout, parseHyprActiveWorkspace, parseMangoLayouts, parseMangoLayout } from "../../model/normalize.mjs";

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
    'connect{"name":"Office"}', 'join{"name":"Cafe"}', 'join{"name":"Neighbour"}', "nmtui"]);
  const scanOn = c.actions[1];
  assert.equal(scanOn.role, "open");
  assert.equal(scanOn.hidden, true);
  assert.equal(c.actions[2].role, "dismiss");
  assert.match(c.actions[5].label, /Cafe 80% \(new, open\)/);
  assert.match(validate("network", c, "connect", { name: "Cafe" }), /does not take/); // unknown: no direct connect
  assert.equal(c.detail.networks.length, 4);
});

test("network: Wi-Fi off lists no networks; no terminal disables the hand-offs", () => {
  const off = network.derive(net({ wifiEnabled: false }));
  assert.deepEqual(ids(off), ["toggleWifi", "nmtui"]);
  assert.equal(off.actions[0].label, "Wi-Fi on");
  const corp = raw(); corp.devices[0].networks[4].security = 2;   // Wpa2Eap: more than a password
  const noTerm = network.derive(Object.assign(net({}, { terminal: "absent" }), { networks: normalizeNetwork(corp).networks }));
  const setup = noTerm.actions.find((a) => a.id === "setup");
  assert.equal(setup.enabled, false);
  assert.match(setup.reason, /no terminal/);
  assert.equal(network.derive(net({}, { lastError: "connect Office: NoSecrets" })).level, "notice");
});

test("network: the join prompt takes a password for its own network only, and never echoes it", () => {
  const at = (state) => network.derive(net({}, { joining: { name: "Neighbour", state, error: "", tries: 0 } }));
  const c = at("prompt"), v = (x, arg) => network.validate(x, "joinSubmit", arg);
  assert.equal(c.detail.join.name, "Neighbour");
  assert.equal(v(c, { name: "Neighbour", password: "hunter2hunter2" }), "");
  assert.match(v(c, { name: "Cafe", password: "hunter2hunter2" }), /prompt is open/);
  assert.match(v(c, { name: "Neighbour", password: "" }), /needs a password/);
  assert.match(v(at("checking"), { name: "Neighbour", password: "hunter2hunter2" }), /disabled: connecting/);
  assert.match(v(network.derive(net()), { name: "Neighbour", password: "hunter2hunter2" }), /no password prompt/);
  for (const x of [{ name: "Cafe", password: "hunter2" }, { name: "Neighbour", password: 5 }]) assert.doesNotMatch(v(c, x), /hunter2/);
  assert.equal(network.validate(at("checking"), "joinCancel", { name: "Neighbour" }), "");
});

test("network: passwords NetworkManager would refuse are caught first", () => {
  assert.deepEqual([3, 5, 1, 10, 9, 2, 6, 11].map(wifiAuth), ["psk", "psk", "sae", "open", "open", "other", "other", "other"]);
  assert.match(pskProblem("psk", "1234567"), /at least 8/);
  assert.equal(pskProblem("psk", "12345678"), "");
  assert.equal(pskProblem("psk", "a".repeat(63)), "");
  assert.match(pskProblem("psk", "z".repeat(64)), /at most 63/);
  assert.equal(pskProblem("psk", "a".repeat(64)), "");   // 64 hex digits: the key itself
  assert.equal(pskProblem("psk", "пароль12"), "");
  assert.equal(pskProblem("sae", "abc"), "");
  assert.equal(joinFailText(1), "wrong password");
  assert.match(joinFailText(0), /could not connect/);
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

// Storage moved to UDisks2 in Stage 7: tests/model/storage.test.mjs.

// ---- layout
test("layout: click switches to the next in the cycle; Hyprland per-workspace and MangoWC", () => {
  const cfg = { cycle: ["dwindle", "scrolling"], mangoCycle: ["tile", "scroller"] };
  const c = layout.derive({ status: "ready", backend: "hyprland", layout: "dwindle", lastError: "" }, cfg);
  assert.equal(c.label, "dwindle");
  assert.deepEqual(ids(c), ['setLayout{"layout":"dwindle"}-', 'setLayout{"layout":"scrolling"}']);
  assert.equal(c.actions.find((a) => a.role === "primary").arg.layout, "scrolling");
  assert.equal(layout.derive({ status: "unavailable", error: "layout switching requires Hyprland or MangoWC" }, cfg).state, "unavailable");
  // A layout outside the cycle (set elsewhere): the first in the cycle is next.
  assert.equal(layout.derive({ status: "ready", backend: "hyprland", layout: "master" }, cfg).actions.find((a) => a.role === "primary").arg.layout, "dwindle");
  assert.equal(parseHyprLayout('{"option": "general:layout", "str": "dwindle", "set": true }'), "dwindle");
  assert.equal(parseHyprLayout("no such option"), null);
  assert.deepEqual(parseHyprActiveWorkspace('{"id": 2, "name": "2", "tiledLayout": "scrolling"}'), { id: 2, name: "2", layout: "scrolling" });
  assert.deepEqual(parseHyprActiveWorkspace('{"id": -99, "name": "special:magic"}'), { id: -99, name: "special:magic", layout: null });
  assert.equal(parseHyprActiveWorkspace("bad"), null);

  assert.deepEqual([c.label, c.detail.mode], ["dwindle", "dwindle"]);
  const sc = layout.derive({ status: "ready", backend: "mango", layout: "scroller", lastError: "" }, cfg);
  assert.deepEqual([sc.label, sc.detail.mode, sc.detail.layout], ["scroll", "scroll", "scroller"]);
  assert.equal(layout.derive({ status: "ready", backend: "mango", layout: "grid" }, cfg).detail.mode, "other");
  const mc = layout.derive({ status: "ready", backend: "mango", layout: "tile", lastError: "" }, cfg);
  assert.equal(mc.label, "tile");
  assert.equal(mc.detail.backend, "mango");
  assert.deepEqual(ids(mc), ['setLayout{"layout":"tile"}-', 'setLayout{"layout":"scroller"}']);
  assert.equal(mc.actions.find((a) => a.role === "primary").arg.layout, "scroller");

  const symMap = parseMangoLayouts('{"layouts":[{"symbol":"T","name":"tile"},{"symbol":"S","name":"scroller"}]}');
  assert.deepEqual(symMap, { T: "tile", S: "scroller" });
  assert.equal(parseMangoLayout('{"monitors":[{"name":"eDP-1","active":false,"layout_symbol":"T"},{"name":"HDMI-A-1","active":true,"layout_symbol":"S"}]}', symMap), "scroller");
  assert.equal(parseMangoLayout('{"monitors":[{"name":"eDP-1","active":true,"layout_symbol":"CT"}]}', null), "center_tile");
  assert.equal(parseMangoLayout("bad json", symMap), null);
});
