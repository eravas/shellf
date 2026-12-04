// model/clocktick.mjs with a fake clock (Stage 10e): the hold until the minute boundary is
// computed from the times given, never from the real clock, so these are deterministic.
// DST and odd offsets: process.env.TZ is set per test (node re-reads it).
import { test } from "node:test";
import assert from "node:assert/strict";
import { minuteStart, onTick, onRelease } from "../../model/clocktick.mjs";

const M = 50;   // ClockModel's lateMarginMs
const at = (iso) => Date.parse(iso);
function inZone(tz, fn) {
  const old = process.env.TZ;
  process.env.TZ = tz;
  try { fn(); } finally { if (old === undefined) delete process.env.TZ; else process.env.TZ = old; }
}

test("a tick 300 ms early is held until 50 ms past the boundary, then the wall minute shows", () => {
  inZone("UTC", () => {
    const boundary = at("2026-12-04T10:00:00Z");
    assert.deepEqual(onTick(boundary, boundary - 300, M), { holdMs: 350 });
    // The hold fires 50 ms past :00 → that minute.
    assert.deepEqual(onRelease(boundary, boundary + 50, M), { show: boundary, steppedBack: false });
  });
});

test("a tick on or after the boundary shows at once", () => {
  assert.deepEqual(onTick(at("2026-12-04T10:00:00Z"), at("2026-12-04T10:00:00.400Z"), M), { show: at("2026-12-04T10:00:00Z") });
  assert.deepEqual(onTick(at("2026-12-04T10:00:00Z"), at("2026-12-04T10:00:00Z"), M), { show: at("2026-12-04T10:00:00Z") });
});

test("the hold timer firing early (still before :00) holds again, never shows early", () => {
  const b = at("2026-12-04T10:00:00Z");
  assert.deepEqual(onRelease(b, b - 20, M), { holdMs: 70 });
});

test("after suspend: a hold that fires much later shows the wall clock's minute, not the held one", () => {
  inZone("UTC", () => {
    const held = at("2026-12-04T10:00:00Z");
    const resumed = at("2026-12-04T10:47:13.250Z");
    assert.deepEqual(onRelease(held, resumed, M), { show: at("2026-12-04T10:47:00Z"), steppedBack: false });
  });
});

test("the wall clock stepped back during the hold (more than 1 s): show it as it is", () => {
  inZone("UTC", () => {
    const held = at("2026-12-04T10:00:00Z");
    const now = at("2026-12-04T09:58:30.500Z");
    assert.deepEqual(onRelease(held, now, M), { show: at("2026-12-04T09:58:00Z"), steppedBack: true });
  });
});

test("DST forward (Europe/London 2026-03-29 01:00 UTC: 01:00 GMT → 02:00 BST): the boundary is held to as usual", () => {
  inZone("Europe/London", () => {
    const b = at("2026-03-29T01:00:00Z");   // local 02:00 BST, the minute after local 00:59 GMT
    assert.deepEqual(onTick(b, b - 200, M), { holdMs: 250 });
    const r = onRelease(b, b + 50, M);
    assert.equal(r.show, b);
    assert.equal(new Date(r.show).getHours(), 2);
    assert.equal(new Date(r.show).getMinutes(), 0);
  });
});

test("DST back (Europe/London 2026-10-25 01:00 UTC: 02:00 BST → 01:00 GMT): the repeated hour's minutes are found", () => {
  inZone("Europe/London", () => {
    const b = at("2026-10-25T01:00:00Z");   // local 01:00 GMT, right after local 01:59 BST
    const r = onRelease(b, b + 30_000, M);
    assert.equal(r.show, b);
    assert.equal(new Date(r.show).getHours(), 1);
    assert.equal(minuteStart(b + 59_999), b);
  });
});

test("a zone whose offset isn't whole minutes: the local minute starts off UTC's", () => {
  // Africa/Monrovia was UTC−0:44:30 until 1972: at 12:00:00 UTC the local time is 11:15:30,
  // so local minutes start at :30 UTC seconds. (getTimezoneOffset() rounds it to 44 minutes;
  // the local seconds show the real offset.)
  inZone("Africa/Monrovia", () => {
    const t = at("1970-06-01T12:00:00Z");
    const localSec = new Date(t).getSeconds();
    const start = minuteStart(t);
    assert.equal(new Date(start).getSeconds(), 0);
    assert.ok(start <= t && t < start + 60000);
    assert.equal(start % 60000, localSec === 0 ? 0 : (60 - localSec) * 1000);
  });
});
