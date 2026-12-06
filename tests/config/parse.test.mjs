import { test } from "node:test";
import assert from "node:assert/strict";
import { parseConfig } from "../../config/parse.mjs";
import { DEFAULTS } from "../../config/defaults.mjs";

test("valid JSON is taken as is", () => {
  const r = parseConfig(JSON.stringify({ bar: { edge: "right", thickness: 32 }, workspaces: { count: 9 } }));
  assert.equal(r.ok, true);
  assert.deepEqual(r.errors, []);
  assert.equal(r.config.bar.edge, "right");
  assert.equal(r.config.bar.thickness, 32);
  assert.equal(r.config.workspaces.count, 9);
  assert.deepEqual(r.config.clock, DEFAULTS.clock); // missing keys take defaults
});

// Stage 9: // line comments are allowed (the example config uses them); block comments
// are not (still a parse error, said so).
test("// comments are allowed; /* */ comments are a parse error", () => {
  assert.equal(parseConfig('{ // edge\n "bar": { "edge": "right" } }').config.bar.edge, "right");
  const r = parseConfig('{ /* edge */ "bar": { "edge": "right" } }');
  assert.equal(r.ok, false);
  assert.match(r.parseError, /./);
});

test("empty text and non-objects are parse errors", () => {
  assert.equal(parseConfig("").ok, false);
  assert.equal(parseConfig("[]").ok, false);
  assert.equal(parseConfig("42").ok, false);
  assert.equal(parseConfig("null").ok, false);
});

test("an invalid value falls back alone; valid neighbours are kept", () => {
  const r = parseConfig(JSON.stringify({ bar: { edge: "top", thickness: 50 } }));
  assert.equal(r.ok, true);
  assert.equal(r.config.bar.edge, "left");
  assert.equal(r.config.bar.thickness, 50);
  assert.deepEqual(r.errors.map((e) => e.key), ["bar.edge"]);

  const cyc = parseConfig(JSON.stringify({ layout: { cycle: [true, false, null], mangoCycle: ["tile", "center_tile"] } }));
  assert.deepEqual(cyc.config.layout.cycle, DEFAULTS.layout.cycle);
  assert.deepEqual(cyc.config.layout.mangoCycle, ["tile", "center_tile"]);
  assert.deepEqual(cyc.errors.map((e) => e.key), ["layout.cycle"]);

  const badMango = parseConfig(JSON.stringify({ layout: { mangoCycle: ["bad-name!"] } }));
  assert.deepEqual(badMango.config.layout.mangoCycle, DEFAULTS.layout.mangoCycle);
  assert.deepEqual(badMango.errors.map((e) => e.key), ["layout.mangoCycle"]);
});

test("unknown keys are reported, not silently ignored", () => {
  const r = parseConfig(JSON.stringify({ bar: { egde: "right" }, colour: "red" }));
  assert.deepEqual(r.errors.map((e) => e.key).sort(), ["bar.egde", "colour"]);
  assert.equal(r.config.bar.edge, "left");
});

test("a section that isn't an object falls back to defaults", () => {
  const r = parseConfig(JSON.stringify({ bar: "left" }));
  assert.deepEqual(r.config.bar, DEFAULTS.bar);
  assert.deepEqual(r.errors.map((e) => e.key), ["bar"]);
});

test("criticalPercent above warnPercent resets both", () => {
  const r = parseConfig(JSON.stringify({ battery: { warnPercent: 10, criticalPercent: 30 } }));
  assert.deepEqual(r.config.battery, DEFAULTS.battery);
  assert.equal(r.errors.length, 1);
});

test("the result never aliases DEFAULTS", () => {
  const r = parseConfig("{}");
  r.config.bar.edge = "right";
  assert.equal(DEFAULTS.bar.edge, "left");
});

test("Stage 3a keys: steps, dry run, confirm time", () => {
  const r = parseConfig(JSON.stringify({ volume: { step: 2 }, brightness: { step: 10 }, power: { confirmMs: 5000 }, dryRun: true,
    apps: { terminal: ["alacritty", "-e"] } }));
  assert.deepEqual(r.errors, []);
  assert.equal(r.config.volume.step, 2);
  assert.equal(r.config.dryRun, true);
  assert.deepEqual(r.config.apps.terminal, ["alacritty", "-e"]);
  const bad = parseConfig(JSON.stringify({ dryRun: "yes", power: { confirmMs: 10 }, volume: { step: 0 }, apps: { terminal: [] } }));
  assert.deepEqual(bad.errors.map((e) => e.key).sort(), ["apps.terminal", "dryRun", "power.confirmMs", "volume.step"]);
  assert.equal(bad.config.dryRun, false);
});

test("notifications.external accepts none/swaync and rejects invalid values", () => {
  const s = parseConfig(JSON.stringify({ notifications: { enabled: false, external: "swaync" } }));
  assert.deepEqual(s.errors, []);
  assert.equal(s.config.notifications.enabled, false);
  assert.equal(s.config.notifications.external, "swaync");
  const bad = parseConfig(JSON.stringify({ notifications: { external: "mako" } }));
  assert.equal(bad.config.notifications.external, "none");
  assert.deepEqual(bad.errors.map((e) => e.key), ["notifications.external"]);
});

test("prototype property names are reported as unknown keys and lock.allowEmpty parses", () => {
  const r = parseConfig('{"toString": 1, "lock": {"allowEmpty": true}}');
  assert.equal(r.ok, true);
  assert.equal(r.config.lock.allowEmpty, true);
  assert.ok(r.errors.some((e) => e.key === "toString"));
});
