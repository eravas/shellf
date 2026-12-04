import { test } from "node:test";
import assert from "node:assert/strict";
import { parseConfig } from "../../config/parse.mjs";
import { DEFAULTS } from "../../config/defaults.mjs";
import { derive } from "../../contract/config.mjs";
import { modeFor } from "../../presentation/modes.mjs";

const parse = (o) => parseConfig(JSON.stringify(o));

test("defaults: skin mode, the plain skin, not compact, no unlock hold", () => {
  assert.equal(DEFAULTS.presentation.default, "skin");
  assert.equal(DEFAULTS.appearance.skin, "brut");     // Stage 10e
  assert.equal(DEFAULTS.appearance.scheme, "light");
  assert.equal(DEFAULTS.bar.compact, false);
  assert.equal(DEFAULTS.lock.transitionMaxMs, 0);
  assert.deepEqual(parse({}).notices, []);
});

test("presentation: \"plain\" is an alias of \"skin\", one notice per key; \"real\" is gone", () => {
  const r = parse({ presentation: { default: "plain", overrides: { clock: "plain", volume: "debug" } } });
  assert.equal(r.config.presentation.default, "skin");
  assert.deepEqual(r.config.presentation.overrides, { clock: "skin", volume: "debug" });
  assert.deepEqual(r.notices.map((n) => n.key), ["presentation.default", "presentation.overrides.clock"]);
  assert.deepEqual(r.errors, []);
  const real = parse({ presentation: { default: "real" } });
  assert.equal(real.config.presentation.default, "skin");
  assert.match(real.errors[0].message, /must be one of "debug", "skin", "plain"/);
});

test("appearance.skin, bar.compact", () => {
  assert.equal(parse({ appearance: { skin: "scene-stub" } }).config.appearance.skin, "scene-stub");
  assert.equal(parse({ appearance: { skin: "../x" } }).errors[0].key, "appearance.skin");
  assert.equal(parse({ bar: { compact: true } }).config.bar.compact, true);
  assert.equal(parse({ bar: { compact: "yes" } }).errors[0].key, "bar.compact");
});

test("lock.transitionMaxMs: clamped to 0–3000 with a notice; non-integers refused", () => {
  assert.equal(parse({ lock: { transitionMaxMs: 800 } }).config.lock.transitionMaxMs, 800);
  const hi = parse({ lock: { transitionMaxMs: 9000 } });
  assert.equal(hi.config.lock.transitionMaxMs, 3000);
  assert.match(hi.notices[0].message, /9000 is outside 0–3000; using 3000/);
  assert.equal(parse({ lock: { transitionMaxMs: -5 } }).config.lock.transitionMaxMs, 0);
  const bad = parse({ lock: { transitionMaxMs: 1.5 } });
  assert.equal(bad.config.lock.transitionMaxMs, 0);
  assert.equal(bad.errors[0].key, "lock.transitionMaxMs");
});

test("config contract: notices → state degraded (level notice); errors still win", () => {
  const n = [{ key: "appearance.skin", message: 'skin "x": broken; using plain' }];
  const c = derive({ status: "ok", path: "/c", errors: [], notices: n });
  assert.equal(c.state, "degraded");
  assert.equal(c.level, "notice");
  assert.deepEqual(c.detail.notices, n);
  assert.equal(derive({ status: "ok", path: "/c", errors: [{ key: "k", message: "m" }], notices: n }).state, "error");
  assert.equal(derive({ status: "missing", path: "/c", errors: [], notices: n }).state, "degraded");
  assert.equal(derive({ status: "missing", path: "/c", errors: [] }).state, "absent");
  assert.equal(derive({ status: "ok", path: "/c", errors: [] }).state, "ok");
});

test("modes: skin needs a usable skin; plain still read as skin", () => {
  assert.equal(modeFor({ default: "skin" }, "clock", true), "skin");
  assert.equal(modeFor({ default: "skin" }, "clock", false), "debug");
  assert.equal(modeFor({ default: "plain" }, "clock", true), "skin");
  assert.equal(modeFor({ default: "skin", overrides: { clock: "debug" } }, "clock", true), "debug");
  assert.equal(modeFor({ default: "debug" }, "", true), "debug");
});
