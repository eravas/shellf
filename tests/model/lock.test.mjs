import { test } from "node:test";
import assert from "node:assert/strict";
import { parseConf, parseTally, state } from "../../model/faillock.mjs";
import * as lock from "../../contract/lock.mjs";

test("faillock.conf: defaults, overrides, comments, never", () => {
  assert.deepEqual(parseConf(""), { deny: 3, failInterval: 900, unlockTime: 600 });
  assert.deepEqual(parseConf("# deny = 9\ndeny = 5\n unlock_time=120 # two minutes\nfail_interval = 60\n"), { deny: 5, failInterval: 60, unlockTime: 120 });
  assert.equal(parseConf("unlock_time = never").unlockTime, 0);
  assert.deepEqual(parseConf("deny = lots\ndeny = 5foo\ndeny = never\nunlock_time = 10m\n"), { deny: 3, failInterval: 900, unlockTime: 600 });
});

const TALLY = `alice:
When                Type  Source                                           Valid
2026-12-03 13:00:00 TTY   /dev/tty3                                            V
2026-12-03 13:20:00 SVC   login                                                V
2026-12-03 13:21:00 SVC   login                                                I
`;
const T = (hms) => new Date(2026, 11, 3, ...hms.split(":").map(Number)).getTime();

test("faillock tally: parsed as local times, valid flag", () => {
  const r = parseTally(TALLY);
  assert.equal(r.length, 3);
  assert.equal(r[0].time, T("13:00:00"));
  assert.deepEqual(r.map((x) => x.valid), [true, true, false]);
  assert.deepEqual(parseTally("alice:\nWhen Type Source Valid\n"), []);
});

test("faillock state: failures inside fail_interval, attempts left, lockout end", () => {
  const conf = { deny: 3, failInterval: 900, unlockTime: 600 };
  const r = parseTally(TALLY);
  // 13:22: the 13:00 one is older than 15 min; one valid in the window
  assert.deepEqual(state(r, conf, T("13:22:00")), { failures: 1, attemptsLeft: 2, lockedUntil: 0 });
  const three = parseTally(TALLY.replace(/13:00:00/, "13:19:00").replace(" I\n", " V\n"));
  assert.deepEqual(state(three, conf, T("13:22:00")), { failures: 3, attemptsLeft: 0, lockedUntil: T("13:31:00") });
  assert.equal(state(three, conf, T("13:31:30")).lockedUntil, 0);              // over
  assert.equal(state(three, { deny: 3, failInterval: 900, unlockTime: 0 }, T("13:22:00")).lockedUntil, Infinity);
  assert.equal(state(three, { deny: 3, failInterval: 0, unlockTime: 600 }, T("23:59:00")).failures, 3);
  assert.deepEqual(state([{ time: T("13:30:00") + 10000, valid: true }], conf, T("13:22:00")), { failures: 0, attemptsLeft: 3, lockedUntil: 0 });
  assert.equal(state([], conf, T("13:22:00")).attemptsLeft, 3);
});

const input = (o = {}) => Object.assign({ state: "locked", faillock: { failures: 0, attemptsLeft: 3, lockedUntil: 0, deny: 3, unlockTime: 600 },
  caps: "off", message: "", messageIsError: false, prompt: "", error: "", lastError: "" }, o);

test("lock contract: there is no unlock action, ever", () => {
  for (const st of ["unlocked", "locking", "locked", "checking", "wrong", "lockedOut", "error"]) {
    const c = lock.derive(input({ state: st }));
    assert.ok(!c.actions.some((a) => /unlock/i.test(a.id)), st);
  }
});

test("lock contract: wantLocked in every locked state; submit only when waiting for a password", () => {
  assert.equal(lock.derive(input({ state: "unlocked" })).detail.wantLocked, false);
  for (const st of ["locking", "locked", "checking", "wrong", "lockedOut", "error"]) assert.equal(lock.derive(input({ state: st })).detail.wantLocked, true, st);
  const can = (st) => lock.derive(input({ state: st })).actions.find((a) => a.id === "submit").enabled;
  assert.deepEqual(["locked", "wrong", "error", "checking", "lockedOut", "locking"].map(can), [true, true, true, false, false, false]);
  assert.match(lock.validate(lock.derive(input({ state: "checking" })), "submit", { password: "x" }), /disabled: checking/);
});

test("lock contract: the password is free text, checked, never echoed", () => {
  const c = lock.derive(input());
  assert.equal(lock.validate(c, "submit", { password: "hunter2" }), "");
  for (const bad of [{ password: "" }, {}, { password: 7 }]) {
    const why = lock.validate(c, "submit", bad);
    assert.ok(why && !why.includes("hunter2"));
  }
  assert.match(lock.validate(lock.derive(input({ state: "unlocked" })), "lock", {}), /^$/);
  assert.match(lock.validate(c, "lock", {}), /already locked/);
});

test("lock contract: wrong → attempts hint; lockout → until when; levels", () => {
  const w = lock.derive(input({ state: "wrong", faillock: { failures: 1, attemptsLeft: 2, lockedUntil: 0, deny: 3, unlockTime: 600 } }));
  assert.equal(w.detail.hint, "2 attempts left before a 10-minute lockout.");
  assert.equal(w.level, "warning");
  const until = new Date(2026, 11, 3, 14, 32).getTime();
  const o = lock.derive(input({ state: "lockedOut", faillock: { failures: 3, attemptsLeft: 0, lockedUntil: until, deny: 3, unlockTime: 600 } }));
  assert.match(o.detail.lockoutText, /Locked out until 14:32/);
  assert.equal(o.level, "critical");
  assert.equal(o.detail.canSubmit, false);
  const never = lock.derive(input({ state: "lockedOut", faillock: { failures: 3, attemptsLeft: 0, lockedUntil: Infinity, deny: 3, unlockTime: 0 } }));
  assert.match(never.detail.lockoutText, /faillock --reset/);
  assert.equal(lock.derive(input({ state: "wrong", faillock: null })).detail.hint, "");   // unknown: no count shown
});

test("lock contract: allowEmpty permits empty submit only when configured", () => {
  const cClosed = lock.derive(input({ allowEmpty: false }));
  assert.match(lock.validate(cClosed, "submit", { password: "" }), /needs a password/);
  const cOpen = lock.derive(input({ allowEmpty: true }));
  assert.equal(lock.validate(cOpen, "submit", { password: "" }), "");
  assert.match(lock.validate(cOpen, "submit", []), /needs a password/);
});
