import { test } from "node:test";
import assert from "node:assert/strict";
import { validate, LEVELS } from "../../contract/shape.mjs";
import * as volume from "../../contract/volume.mjs";
import * as brightness from "../../contract/brightness.mjs";
import * as power from "../../contract/power.mjs";
import * as battery from "../../contract/battery.mjs";
import * as workspace from "../../contract/workspace.mjs";
import { DEFAULTS } from "../../config/defaults.mjs";

function shape(c) {
  assert.ok(LEVELS.includes(c.level), `level ${c.level}`);
  assert.ok(c.label.length > 0, "label is never blank");
  assert.equal(typeof c.detail.error, "string");
  for (const a of c.actions) assert.equal(typeof a.enabled, "boolean");
  return c;
}
const ids = (c) => c.actions.map((a) => a.id + (a.arg ? JSON.stringify(a.arg) : "") + (a.enabled ? "" : "-"));
const role = (c, r) => c.actions.find((a) => a.role === r);

// ---- generic validate
test("validate: the call must match a listed, enabled action, id and argument", () => {
  const c = { actions: [
    { id: "step", label: "+5", enabled: true, arg: { delta: 5 } },
    { id: "step", label: "-5", enabled: true, arg: { delta: -5 } },
    { id: "toggleMute", label: "mute", enabled: false, reason: "not ready" },
  ] };
  assert.equal(validate("volume", c, "step", { delta: 5 }), "");
  assert.equal(validate("volume", c, "step", { delta: -5 }), "");
  assert.match(validate("volume", c, "step", { delta: 7 }), /does not take/);
  assert.match(validate("volume", c, "step", {}), /does not take/);
  assert.match(validate("volume", c, "step", { delta: 5, x: 1 }), /does not take/);
  assert.match(validate("volume", c, "toggleMute"), /disabled: not ready/);
  assert.match(validate("volume", c, "nope"), /no action "nope"/);
  assert.equal(validate("x", { actions: [{ id: "a", label: "a", enabled: true }] }, "a", undefined), "");
});

// ---- volume
const vcfg = DEFAULTS.volume;
const vol = (o) => Object.assign({ status: "ready", backend: "pipewire", percent: 47, muted: false, sink: "Built-in", sinkName: "alsa", lastError: "", mixer: "absent" }, o);

test("volume: states and label", () => {
  assert.equal(shape(volume.derive({ status: "loading" }, vcfg)).state, "loading");
  assert.deepEqual(volume.derive({ status: "loading" }, vcfg).actions, []);
  const e = shape(volume.derive({ status: "error", error: "PipeWire not ready; wpctl: not installed", mixer: "absent" }, vcfg));
  assert.equal(e.state, "error");
  assert.match(e.detail.error, /wpctl/);
  assert.equal(shape(volume.derive(vol({ status: "absent" }), vcfg)).state, "absent");
  const ok = shape(volume.derive(vol(), vcfg));
  assert.equal(ok.state, "ok");
  assert.equal(ok.label, "47%");
  assert.equal(ok.detail.sink, "Built-in");
  assert.equal(shape(volume.derive(vol({ muted: true }), vcfg)).state, "muted");
  assert.equal(volume.derive(vol({ lastError: "wpctl set-volume: exit 1" }), vcfg).level, "notice");
});

test("volume: actions — click mutes, wheel steps, mixer only if installed", () => {
  const c = volume.derive(vol(), vcfg);
  assert.deepEqual(ids(c), ["toggleMute", 'step{"delta":5}', 'step{"delta":-5}', "openMixer-", "set"]);   // set: Stage 10c
  assert.equal(role(c, "primary").id, "toggleMute");
  assert.deepEqual(role(c, "up").arg, { delta: 5 });
  assert.deepEqual(role(c, "down").arg, { delta: -5 });
  assert.equal(c.actions[3].label, "pavucontrol-qt");
  assert.match(c.actions[3].reason, /pavucontrol-qt is not installed/);
  assert.equal(volume.derive(vol({ muted: true }), vcfg).actions[0].label, "unmute");
  assert.equal(volume.derive(vol({ mixer: "ok" }), vcfg).actions[3].enabled, true);
  // Not ready: the level actions are listed but disabled; nothing reaches the model.
  const err = volume.derive({ status: "error", error: "x", mixer: "ok" }, vcfg);
  assert.match(validate("volume", err, "toggleMute"), /disabled/);
  assert.equal(validate("volume", err, "openMixer"), "");
  // Choosing the output (PipeWire): one action per device, the current one disabled.
  const two = volume.derive(vol({ devices: [{ name: "alsa", description: "Built-in" }, { name: "usb", description: "USB DAC" }] }), vcfg);
  assert.deepEqual(ids(two).slice(4), ['setDevice{"name":"alsa"}-', 'setDevice{"name":"usb"}', "set"]);
  assert.equal(two.actions[5].label, "USB DAC");
  // The step follows config.
  assert.deepEqual(role(volume.derive(vol(), { step: 2 }), "up").arg, { delta: 2 });
});

// ---- brightness
test("brightness: unavailable without brightnessctl, steps when ready", () => {
  const bcfg = DEFAULTS.brightness;
  assert.equal(shape(brightness.derive({ status: "loading" }, bcfg)).state, "loading");
  const u = shape(brightness.derive({ status: "unavailable", error: "brightnessctl is not installed" }, bcfg));
  assert.equal(u.state, "unavailable");
  assert.match(u.detail.error, /not installed/);
  assert.deepEqual(u.actions, []);
  assert.equal(shape(brightness.derive({ status: "error", error: "brightnessctl: exit 1" }, bcfg)).state, "error");
  const ok = shape(brightness.derive({ status: "ready", percent: 23, device: "intel_backlight", live: true, lastError: "" }, bcfg));
  assert.equal(ok.label, "23%");
  assert.equal(ok.detail.live, true);
  assert.deepEqual(ids(ok), ['step{"delta":5}', 'step{"delta":-5}', "set"]);   // set: Stage 10c
  assert.equal(role(ok, "primary"), undefined); // a click opens the popover
});

// ---- power
const pin = (o) => Object.assign({ pending: "", busy: "", dryRun: false, needsConfirm: ["logout", "reboot", "poweroff"], confirmMs: 10000, last: null }, o);

test("power: idle lists all five; destructive ones say they ask first", () => {
  const c = shape(power.derive(pin()));
  assert.equal(c.state, "idle");
  assert.equal(c.label, "pwr");
  assert.deepEqual(c.actions.map((a) => a.id), ["lock", "suspend", "logout", "reboot", "poweroff"]);
  assert.deepEqual(c.actions.map((a) => a.label), ["lock", "suspend", "logout…", "reboot…", "poweroff…"]);
  assert.equal(c.actions.find((a) => a.id === "reboot").closes, false); // stays open for the confirm
  assert.equal(c.actions.find((a) => a.id === "lock").closes, true);
  assert.equal(validate("power", c, "confirm"), 'power has no action "confirm"');
});

test("power: confirm state offers cancel first, then confirm", () => {
  const c = shape(power.derive(pin({ pending: "reboot" })));
  assert.equal(c.state, "confirm");
  assert.equal(c.level, "warning");
  assert.equal(c.label, "reboot?");
  assert.deepEqual(c.actions.map((a) => a.id), ["cancel", "confirm"]);
  assert.equal(c.actions[0].role, "dismiss");
  assert.match(validate("power", c, "reboot"), /no action/); // no second request while one waits
});

test("power: dry run is visible; running and failure", () => {
  assert.equal(power.derive(pin({ dryRun: true })).label, "dry");
  const r = shape(power.derive(pin({ busy: "suspend" })));
  assert.equal(r.state, "running");
  assert.ok(r.actions.every((a) => !a.enabled));
  const f = shape(power.derive(pin({ last: { action: "suspend", argv: [], dryRun: false, ok: false, error: "Interactive authentication required." } })));
  assert.equal(f.state, "error");
  assert.match(f.detail.error, /suspend: Interactive/);
  assert.ok(f.actions.every((a) => a.enabled)); // can try again
  assert.equal(power.derive(pin({ last: { action: "lock", ok: true, dryRun: true, error: "" } })).state, "idle");
});

// ---- battery: estimate and power profile
const bat = { status: "ready", present: true, percent: 50, onAC: false, upowerState: "Discharging", minutesToEmpty: 125, minutesToFull: null };

test("battery: time estimate text", () => {
  assert.equal(battery.derive(bat, DEFAULTS.battery).detail.timeText, "2h 05m left");
  assert.equal(battery.derive(Object.assign({}, bat, { upowerState: "Charging", minutesToEmpty: null, minutesToFull: 40 }), DEFAULTS.battery).detail.timeText, "40m to full");
  assert.equal(battery.derive(Object.assign({}, bat, { upowerState: "FullyCharged", minutesToEmpty: null }), DEFAULTS.battery).detail.timeText, "");
});

test("battery: power profile when power-profiles-daemon is there, absent otherwise", () => {
  const p = { status: "ready", profile: "balanced", profiles: ["power-saver", "balanced", "performance"], lastError: "" };
  const c = shape(battery.derive(bat, DEFAULTS.battery, p));
  assert.equal(c.detail.profile, "balanced");
  assert.deepEqual(ids(c), ['setProfile{"profile":"power-saver"}', 'setProfile{"profile":"balanced"}-', 'setProfile{"profile":"performance"}']);
  const absent = shape(battery.derive(bat, DEFAULTS.battery, { status: "absent" }));
  assert.equal(absent.detail.profileState, "absent");
  assert.equal(absent.detail.profile, null);
  assert.deepEqual(absent.actions, []);
  const err = battery.derive(bat, DEFAULTS.battery, { status: "error", error: "power-profiles-daemon did not answer within 3000 ms" });
  assert.match(err.detail.profileError, /did not answer/);
  // No laptop battery (the primary target, maybe): the profile still works.
  assert.equal(battery.derive({ status: "ready", present: false }, DEFAULTS.battery, p).actions.length, 3);
  // Still loading: nothing at all.
  assert.deepEqual(battery.derive({ status: "loading" }, DEFAULTS.battery, p).actions, []);
});

// ---- workspace actions
const wcfg = { count: 4, names: [] };
const wsIn = (kind, list, canActivate = true) => ({
  status: "ready", kind, error: "", focusedOutput: kind === "hyprland" ? "A" : null, canActivate,
  activateNote: canActivate ? "" : "Hyprland switching waits for the Lua dispatch check",
  workspaces: list.map(([index, output, active]) => ({ key: `${index}@${output}`, index, name: String(index), output, active, focused: false, urgent: false })),
});

test("workspace: ext-workspace activates only existing slots on this output", () => {
  const c = shape(workspace.derive(wsIn("ext-workspace", [[1, "A", true], [2, "A", false], [3, "B", true]]), wcfg, "A"));
  assert.deepEqual(ids(c), ['activate{"slot":1}-', 'activate{"slot":2}', 'activate{"slot":3}-', 'activate{"slot":4}-']);
  assert.equal(c.actions[0].reason, "current");
  assert.equal(c.actions[2].reason, "no workspace 3 on A");
  assert.ok(c.actions.every((a) => a.closes));
  assert.deepEqual(c.detail.existingSlots, [1, 2]);
});

test("workspace: Hyprland can switch to any slot (it creates them), once enabled", () => {
  const on = workspace.derive(wsIn("hyprland", [[1, "A", true]]), wcfg, "A");
  assert.deepEqual(ids(on), ['activate{"slot":1}-', 'activate{"slot":2}', 'activate{"slot":3}', 'activate{"slot":4}']);
  const off = workspace.derive(wsIn("hyprland", [[1, "A", true]], false), wcfg, "A");
  assert.ok(off.actions.every((a) => !a.enabled && /Lua dispatch check/.test(a.reason)));
  assert.match(validate("workspace", off, "activate", { slot: 2 }), /disabled: Hyprland switching waits/);
  assert.match(validate("workspace", on, "activate", { slot: 9 }), /does not take/);
});

test("workspace: no actions while loading, unavailable or in error", () => {
  for (const s of ["loading", "unavailable", "error"]) {
    assert.deepEqual(workspace.derive({ status: s, error: "x", workspaces: [] }, wcfg, "A").actions, []);
  }
});

test("workspace: slotNames gives each slot its configured name, \"\" where none (Stage 10e)", () => {
  const cfg = { count: 4, names: ["web", "", "mail"] };
  const c = workspace.derive(wsIn("hyprland", [[1, "A", true]]), cfg, "A");
  assert.deepEqual(c.detail.slotNames, ["web", "", "mail", ""]);
  assert.deepEqual(workspace.derive(wsIn("hyprland", [[1, "A", true]]), { count: 2, names: [] }, "A").detail.slotNames, ["", ""]);
  assert.deepEqual(workspace.derive(wsIn("hyprland", [[1, "A", true]]), { count: 2 }, "A").detail.slotNames, ["", ""]);
  assert.deepEqual(workspace.derive(wsIn("hyprland", [[1, "A", true]]), { count: 3, names: ["a", 5, null, "x"] }, "A").detail.slotNames, ["a", "", ""]);
});
