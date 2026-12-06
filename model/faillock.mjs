// Pure: pam_faillock's state as the lock screen shows it. No Qt; node tests load this.
//
// parseConf(text): /etc/security/faillock.conf → { deny, failInterval, unlockTime } (seconds;
// unlockTime 0 = locked until reset, "never" too). Missing keys keep pam_faillock's
// defaults: deny 3, fail_interval 900, unlock_time 600.
export function parseConf(text) {
  const c = { deny: 3, failInterval: 900, unlockTime: 600 };
  for (const raw of String(text ?? "").split("\n")) {
    const line = raw.replace(/#.*/, "").trim();
    const m = /^(deny|fail_interval|unlock_time)\s*=\s*(\S+)$/.exec(line);
    if (!m) continue;
    let v;
    if (m[1] === "unlock_time" && m[2] === "never") v = 0;
    else if (/^\d+$/.test(m[2])) v = Number(m[2]);
    else continue;
    if (!Number.isSafeInteger(v) || v < 0) continue;
    if (m[1] === "deny") c.deny = v;
    else if (m[1] === "fail_interval") c.failInterval = v;
    else c.unlockTime = v;
  }
  return c;
}

// parseTally(text): `faillock --user <u>` output →
//   [{ time (ms, local time as printed), type, source, valid }]
//   alice:
//   When                Type  Source                                           Valid
//   2026-12-03 13:29:01 TTY   /dev/tty3                                            V
export function parseTally(text) {
  const out = [];
  for (const line of String(text ?? "").split("\n")) {
    const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})\s+(\S+)\s+(.*?)\s+([VI])\s*$/.exec(line);
    if (!m) continue;
    const t = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime();
    out.push({ time: t, type: m[7], source: m[8], valid: m[9] === "V" });
  }
  return out;
}

// → { failures, attemptsLeft, lockedUntil (ms, 0 = not locked out; Infinity = until reset) }
// Counts valid failures inside fail_interval, as pam_faillock does; locked out once they
// reach deny and the last one is younger than unlock_time. Approximate where faillock is
// subtle (it measures fail_interval from the newest failure); the PAM result is what
// actually decides, this only informs.
export function state(tally, conf, now) {
  const recent = (tally ?? []).filter((r) => r.valid && r.time <= now + 1000
    && (conf.failInterval === 0 || now - r.time <= conf.failInterval * 1000));
  const failures = recent.length;
  if (conf.deny <= 0) return { failures, attemptsLeft: null, lockedUntil: 0 };
  let lockedUntil = 0;
  if (failures >= conf.deny) {
    const last = Math.max(...recent.map((r) => r.time));
    lockedUntil = conf.unlockTime === 0 ? Infinity : last + conf.unlockTime * 1000;
    if (lockedUntil <= now) lockedUntil = 0;
  }
  return { failures, attemptsLeft: Math.max(0, conf.deny - failures), lockedUntil };
}
