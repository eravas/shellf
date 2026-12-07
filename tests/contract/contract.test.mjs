import { test } from "node:test";
import assert from "node:assert/strict";
import * as clock from "../../contract/clock.mjs";
import * as battery from "../../contract/battery.mjs";
import * as network from "../../contract/network.mjs";
import * as workspace from "../../contract/workspace.mjs";
import * as config from "../../contract/config.mjs";
import { formatTime } from "../../contract/format.mjs";
import { LEVELS } from "../../contract/shape.mjs";
import { DEFAULTS } from "../../config/defaults.mjs";

// Every contract, whatever the input, has the full shape and a non-blank label.
function shape(c) {
  assert.equal(typeof c.state, "string");
  assert.ok(LEVELS.includes(c.level), `level ${c.level}`);
  assert.ok(c.label.length > 0, "label is never blank");
  assert.equal(typeof c.detail.error, "string");
  assert.ok(Array.isArray(c.actions));
  for (const a of c.actions) {
    assert.equal(typeof a.id, "string");
    assert.equal(typeof a.label, "string");
    assert.equal(typeof a.enabled, "boolean");
  }
  return c;
}

// ---- clock
const t = { status: "ready", year: 2026, month: 12, day: 3, weekday: 4, hours: 9, minutes: 5 };

test("clock: loading until the first value", () => {
  assert.equal(shape(clock.derive(null, DEFAULTS.clock)).state, "loading");
  assert.equal(shape(clock.derive({ status: "loading" }, DEFAULTS.clock)).state, "loading");
});

test("clock: label is the time per format", () => {
  const c = shape(clock.derive(t, DEFAULTS.clock));
  assert.equal(c.state, "ok");
  assert.equal(c.level, "normal");
  assert.equal(c.label, "09:05");
  assert.equal(c.detail.dateText, "Thu 3 Dec");
  assert.equal(c.detail.isoDate, "2026-12-03");
});

test("format tokens and literals", () => {
  assert.equal(formatTime("h:mm ap", { ...t, hours: 0 }), "12:05 am");
  assert.equal(formatTime("h:mm AP", { ...t, hours: 13 }), "1:05 PM");
  assert.equal(formatTime("dddd d MMMM yyyy", t), "Thursday 3 December 2026");
  assert.equal(formatTime("'at' HH'h'", t), "at 09h");
});

// ---- battery
const bcfg = DEFAULTS.battery; // warn 20, critical 10
const b = (o) => ({ status: "ready", present: true, percent: 50, onAC: false, upowerState: "Discharging",
  minutesToEmpty: 100, minutesToFull: null, ...o });

test("battery: shared states", () => {
  assert.equal(shape(battery.derive({ status: "loading" }, bcfg)).state, "loading");
  const e = shape(battery.derive({ status: "error", error: "UPower did not become ready within 8000 ms" }, bcfg));
  assert.equal(e.state, "error");
  assert.equal(e.level, "notice");
  assert.match(e.detail.error, /8000 ms/);
  assert.equal(shape(battery.derive(b({ present: false }), bcfg)).state, "absent");
});

test("battery: UPower states map to contract states", () => {
  const cases = { Charging: "charging", Discharging: "discharging", FullyCharged: "full",
    PendingCharge: "notCharging", Unknown: "unknown", Empty: "discharging" };
  for (const [u, s] of Object.entries(cases)) {
    assert.equal(shape(battery.derive(b({ upowerState: u }), bcfg)).state, s, u);
  }
});

test("battery: thresholds apply only while discharging", () => {
  const lvl = (percent, upowerState = "Discharging") => battery.derive(b({ percent, upowerState }), bcfg).level;
  assert.equal(lvl(21), "normal");
  assert.equal(lvl(20), "warning");
  assert.equal(lvl(11), "warning");
  assert.equal(lvl(10), "critical");
  assert.equal(lvl(0), "critical");
  assert.equal(lvl(5, "Charging"), "normal");
  assert.equal(lvl(50, "Unknown"), "notice");
  assert.equal(battery.derive(b({ percent: 0 }), bcfg).label, "0%");
});

// ---- network
const dev = (o) => ({ kind: "wifi", interface: "wlan0", state: "Disconnected", connected: false, hasLink: false,
  ssid: "", signal: null, ...o });
const net = (o) => ({ status: "ready", backend: "NetworkManager", wifiEnabled: true, connectivity: "Full",
  connectivityChecked: true, devices: [], ...o });
const wifiUp = dev({ state: "Connected", connected: true, ssid: "home", signal: 70 });

test("network: shared states", () => {
  assert.equal(shape(network.derive({ status: "loading" })).state, "loading");
  assert.equal(shape(network.derive({ status: "error", error: "x" })).state, "error");
  assert.equal(shape(network.derive(net({ backend: "None" }))).state, "unavailable");
  assert.equal(shape(network.derive(net({ devices: [dev({ kind: "other" })] }))).state, "absent");
  // The model reports an empty list once the readiness deadline passes: absent, not error.
  assert.equal(shape(network.derive(net({ devices: [] }))).state, "absent");
});

test("network: every NM connectivity value while connected", () => {
  const want = { Full: ["online", "normal"], Limited: ["limited", "warning"], Portal: ["portal", "warning"],
    None: ["offline", "warning"], Unknown: ["online", "normal"] };
  for (const [conn, [state, level]] of Object.entries(want)) {
    const c = shape(network.derive(net({ connectivity: conn, connectivityChecked: conn !== "Unknown", devices: [wifiUp] })));
    assert.equal(c.state, state, conn);
    assert.equal(c.level, level, conn);
  }
  const u = network.derive(net({ connectivity: "Unknown", connectivityChecked: false, devices: [wifiUp] }));
  assert.equal(u.detail.connectivityChecked, false);
});

test("network: wired beats Wi-Fi; labels", () => {
  const wired = dev({ kind: "wired", interface: "eth0", state: "Connected", connected: true, hasLink: true });
  const c = shape(network.derive(net({ devices: [wifiUp, wired] })));
  assert.equal(c.label, "wired");
  assert.equal(c.detail.interface, "eth0");
  const w = network.derive(net({ devices: [wifiUp] }));
  assert.equal(w.label, "home");
  assert.equal(w.detail.signal, 70);
});

test("network: connecting, radioOff, offline", () => {
  assert.equal(shape(network.derive(net({ devices: [dev({ state: "Connecting" })] }))).state, "connecting");
  const off = shape(network.derive(net({ wifiEnabled: false, devices: [dev(), dev({ kind: "wired" })] })));
  assert.equal(off.state, "radioOff");
  assert.equal(off.level, "notice");
  // Wi-Fi off but a cable is plugged in (not yet connected): offline, not radioOff.
  const cable = network.derive(net({ wifiEnabled: false, devices: [dev(), dev({ kind: "wired", hasLink: true })] }));
  assert.equal(cable.state, "offline");
  assert.equal(shape(network.derive(net({ devices: [dev()] }))).state, "offline");
});

// ---- workspace
const wcfg = DEFAULTS.workspaces; // count 6
const ws = (o) => ({ key: "k", index: 1, name: "1", output: "A", active: false, focused: false, urgent: false, ...o });
const adapter = (workspaces, o) => ({ status: "ready", error: "", kind: "hyprland", focusedOutput: "A", workspaces, ...o });

test("workspace: shared states", () => {
  assert.equal(shape(workspace.derive({ status: "loading" }, wcfg, "A")).state, "loading");
  assert.equal(shape(workspace.derive({ status: "unavailable", error: "" }, wcfg, "A")).state, "unavailable");
  const e = shape(workspace.derive({ status: "error", error: "Hyprland did not become ready within 8000 ms" }, wcfg, "A"));
  assert.equal(e.state, "error");
  assert.match(e.detail.error, /within/);
});

test("workspace: two outputs, each bar sees its own slot", () => {
  const input = adapter([
    ws({ index: 1, output: "A", active: true, focused: true }),
    ws({ index: 2, output: "B", active: true }),
    ws({ index: 3, output: "A" }),
  ]);
  const a = shape(workspace.derive(input, wcfg, "A"));
  const b = shape(workspace.derive(input, wcfg, "B"));
  assert.equal(a.detail.slot, 1);
  assert.equal(a.detail.outputFocused, true);
  assert.equal(b.detail.slot, 2);
  assert.equal(b.detail.outputFocused, false);
  assert.equal(b.label, "2");
});

test("workspace: MangoWC, same slot active on two outputs, several active tags", () => {
  const input = adapter([
    ws({ index: 3, output: "A", active: true }),
    ws({ index: 5, output: "A", active: true }),
    ws({ index: 3, output: "B", active: true }),
  ], { kind: "ext-workspace", focusedOutput: null });
  const a = workspace.derive(input, wcfg, "A");
  const b = workspace.derive(input, wcfg, "B");
  assert.equal(a.detail.slot, 3);
  assert.deepEqual(a.detail.activeSlots, [3, 5]);
  assert.equal(a.label, "3+5");   // every active tag, not only the focused one (Stage 10e)
  assert.equal(b.detail.slot, 3);
  assert.equal(b.label, "3");
  assert.equal(a.detail.outputFocused, null); // ext-workspace has no focus
});

test("workspace: two and three active tags on one output (MangoWC): label and slots", () => {
  const two = workspace.derive(adapter([
    ws({ index: 1, output: "A", active: true }), ws({ index: 2, output: "A" }),
    ws({ index: 3, output: "A", active: true, focused: true }),
  ], { kind: "ext-workspace", focusedOutput: null }), wcfg, "A");
  assert.equal(two.state, "ok");
  assert.equal(two.label, "1+3");
  assert.equal(two.detail.slot, 3);              // the focused one
  assert.deepEqual(two.detail.activeSlots, [1, 3]);
  const three = workspace.derive(adapter([
    ws({ index: 1, output: "A", active: true }), ws({ index: 2, output: "A", active: true }),
    ws({ index: 3, output: "A", active: true, focused: true }),
  ], { kind: "ext-workspace", focusedOutput: null }), wcfg, "A");
  assert.equal(three.label, "1+2+3");
  assert.deepEqual(three.detail.activeSlots, [1, 2, 3]);
  // An active tag outside the slots isn't listed; one in-range active tag → its number only.
  const outside = workspace.derive(adapter([
    ws({ index: 2, output: "A", active: true, focused: true }), ws({ index: 21, output: "A", active: true }),
  ], { kind: "ext-workspace", focusedOutput: null }), wcfg, "A");
  assert.equal(outside.label, "2");
});

test("workspace: named/special or out-of-range is unmapped", () => {
  const named = shape(workspace.derive(adapter([ws({ index: null, name: "mail", active: true })]), wcfg, "A"));
  assert.equal(named.state, "unmapped");
  assert.equal(named.label, "mail");
  assert.equal(workspace.derive(adapter([ws({ index: 21, active: true })]), wcfg, "A").state, "unmapped");
  assert.equal(shape(workspace.derive(adapter([]), wcfg, "A")).state, "unmapped");
});

test("workspace: notice when another slot is urgent, on any output", () => {
  const input = adapter([ws({ index: 1, active: true }), ws({ index: 4, output: "B", urgent: true })]);
  const c = workspace.derive(input, wcfg, "A");
  assert.equal(c.level, "notice");
  assert.deepEqual(c.detail.urgentSlots, [4]);
  const self = workspace.derive(adapter([ws({ index: 1, active: true, urgent: true })]), wcfg, "A");
  assert.equal(self.level, "normal");
});


test("workspace: expanded slotCount grows up to 20 while collapsedMax stays cfg.count", () => {
  const high = workspace.derive(adapter([
    ws({ index: 1, output: "A", active: true, focused: true }),
    ws({ index: 15, output: "A" }),
  ]), wcfg, "A");
  assert.equal(high.state, "ok");
  assert.equal(high.detail.collapsedMax, 6);
  assert.equal(high.detail.slotCount, 15);
  assert.deepEqual(high.detail.existingSlots, [1, 15]);
  assert.equal(high.actions.length, 15);

  const max20 = workspace.derive(adapter([
    ws({ index: 20, output: "A", active: true, focused: true }),
  ]), wcfg, "A");
  assert.equal(max20.state, "ok");
  assert.equal(max20.detail.slot, 20);
  assert.equal(max20.detail.collapsedMax, 6);
  assert.equal(max20.detail.slotCount, 20);
  assert.equal(max20.actions.length, 20);
});

// ---- config
test("config: states", () => {
  assert.equal(shape(config.derive({ status: "loading" })).state, "loading");
  assert.equal(shape(config.derive({ status: "missing", path: "/x" })).state, "absent");
  assert.equal(shape(config.derive({ status: "ok", path: "/x", errors: [] })).state, "ok");
  const bad = shape(config.derive({ status: "ok", path: "/x", errors: [{ key: "bar.edge", message: "nope" }] }));
  assert.equal(bad.state, "error");
  assert.match(bad.detail.error, /bar\.edge/);
  const pe = shape(config.derive({ status: "parseError", path: "/x", parseError: "Unexpected token", usingLastGood: true }));
  assert.equal(pe.state, "error");
  assert.match(pe.detail.error, /last good/);
  const pd = config.derive({ status: "parseError", path: "/x", parseError: "x", usingLastGood: false });
  assert.match(pd.detail.error, /using defaults/);
});

// Stage 10e: only a missing argument (undefined, null) is the same as {}.
test("validate: a missing argument equals {}; [], \"\", 0, false never do; a string never equals an array", async () => {
  const { validate, sameArg } = await import("../../contract/shape.mjs");
  const c = { actions: [{ id: "mute", label: "mute", enabled: true }, { id: "step", label: "+5", enabled: true, arg: { delta: 5 } }] };
  for (const ok of [undefined, null, {}]) assert.equal(validate("t", c, "mute", ok), "", JSON.stringify(ok));
  for (const bad of [[], "", 0, false, "x", [1]]) assert.match(validate("t", c, "mute", bad), /does not take/, JSON.stringify(bad));
  assert.equal(validate("t", c, "step", { delta: 5 }), "");
  for (const bad of [{ delta: 5, x: 1 }, { delta: "5" }, { other: 5 }, [5], undefined]) assert.match(validate("t", c, "step", bad), /does not take/, JSON.stringify(bad));
  assert.equal(sameArg("ab", ["a", "b"]), false);
  assert.equal(sameArg({ a: undefined }, { b: undefined }), false);   // same length, different keys
});
