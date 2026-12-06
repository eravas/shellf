import { test } from "node:test";
import assert from "node:assert/strict";
import { stepTarget, settable, VOLUME, BRIGHTNESS } from "../../model/levels.mjs";
import { stepPercent } from "../../model/normalize.mjs";
import * as volume from "../../contract/volume.mjs";
import * as brightness from "../../contract/brightness.mjs";
import { validate } from "../../contract/level.mjs";
import { DEFAULTS } from "../../config/defaults.mjs";

test("stepTarget: clamps in-range values, never lowers >max on delta >= 0, clamps down from >max on delta < 0, guards non-finite", () => {
  for (const [rules, min] of [[VOLUME, 0], [BRIGHTNESS, 1]]) {
    for (let c = -5; c <= 160; c += 0.5) {
      for (const d of [-10, -5, -2, -1, 0, 1, 2, 5, 10]) {
        const cur = Math.round(c);
        const want = d >= 0 && cur >= rules.max ? cur : Math.min(rules.max, Math.max(min, cur + d));
        assert.equal(stepTarget(c, d, rules), want, `${c} ${d} ${JSON.stringify(rules)}`);
      }
    }
  }
  assert.equal(stepTarget(130, 0, VOLUME), 130);
  assert.equal(stepTarget(NaN, 5, VOLUME), 0);
  assert.equal(stepTarget(Infinity, -5, BRIGHTNESS), 1);
  assert.equal(stepTarget(50, NaN, VOLUME), 0);
});

test("stepTarget: the rules spelled out", () => {
  assert.equal(stepTarget(47, 5, VOLUME), 52);
  assert.equal(stepTarget(98, 5, VOLUME), 100);
  assert.equal(stepTarget(130, 5, VOLUME), 130);       // above 100 %: a step up never lowers it
  assert.equal(stepTarget(130, -5, VOLUME), 100);      // a step down from above lands on 100 %
  assert.equal(stepTarget(3, -5, BRIGHTNESS), 1);      // the brightness floor
  assert.equal(stepTarget(1, -5, BRIGHTNESS), 1);
  assert.equal(stepTarget(47.4, 0, VOLUME), 47);
  assert.equal(stepPercent(3, -5, 1), 1);              // the old name still works
});

test("settable: integers within the range only", () => {
  assert.equal(settable(0, VOLUME), true);
  assert.equal(settable(100, VOLUME), true);
  assert.equal(settable(101, VOLUME), false);
  assert.equal(settable(0, BRIGHTNESS), false);
  assert.equal(settable(1, BRIGHTNESS), true);
  assert.equal(settable(50.5, VOLUME), false);
  assert.equal(settable("50", VOLUME), false);
});

const vol = (o = {}) => Object.assign({ status: "ready", backend: "wpctl", percent: 40, muted: false, sink: "S", sinkName: "", mixer: "absent", lastError: "" }, o);
const bri = (o = {}) => Object.assign({ status: "ready", percent: 50, device: "b", live: true, lastError: "" }, o);

test("contracts: set is hidden with role set; detail gives the range", () => {
  const v = volume.derive(vol(), DEFAULTS.volume);
  const s = v.actions.find((a) => a.id === "set");
  assert.deepEqual([s.hidden, s.role, s.enabled, s.arg], [true, "set", true, undefined]);
  assert.deepEqual([v.detail.setMin, v.detail.setMax], [0, 100]);
  const b = brightness.derive(bri(), DEFAULTS.brightness);
  assert.deepEqual([b.detail.setMin, b.detail.setMax], [1, 100]);
  assert.equal(b.actions.find((a) => a.id === "set").role, "set");
});

test("validate set: in-range integers only; floats, strings, out of range, extra keys and disabled refused", () => {
  const v = volume.derive(vol(), DEFAULTS.volume);
  assert.equal(validate("volume", v, "set", { percent: 0 }), "");
  assert.equal(validate("volume", v, "set", { percent: 100 }), "");
  assert.equal(validate("volume", v, "set", { percent: 37 }), "");
  for (const bad of [{ percent: 37.5 }, { percent: "37" }, { percent: -1 }, { percent: 101 }, { percent: null }, {}, { percent: 3, x: 1 }, null])
    assert.match(validate("volume", v, "set", bad), /set( takes|: percent must be)/, JSON.stringify(bad));
  const b = brightness.derive(bri(), DEFAULTS.brightness);
  assert.match(validate("brightness", b, "set", { percent: 0 }), /from 1 to 100/);
  assert.equal(validate("brightness", b, "set", { percent: 1 }), "");
  // Not usable: loading, error, absent (volume); unavailable, error (brightness).
  for (const st of [{ status: "loading" }, { status: "error", error: "x", mixer: "ok" }, { status: "absent", mixer: "ok" }])
    assert.notEqual(validate("volume", volume.derive(st, DEFAULTS.volume), "set", { percent: 5 }), "", st.status);
  for (const st of [{ status: "unavailable", error: "x" }, { status: "error", error: "x" }, { status: "loading" }])
    assert.notEqual(validate("brightness", brightness.derive(st, DEFAULTS.brightness), "set", { percent: 5 }), "", st.status);
  // Every other action still goes through the exact check.
  assert.equal(validate("volume", v, "step", { delta: 5 }), "");
  assert.match(validate("volume", v, "step", { delta: 7 }), /does not take/);
});
