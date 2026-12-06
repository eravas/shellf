import { make, action, validate as exact } from "./shape.mjs";

// input (LockModel.value):
//   { state: "unlocked" | "locking" | "locked" | "checking" | "wrong" | "lockedOut" | "error",
//     faillock: { failures, attemptsLeft, lockedUntil, deny, unlockTime } | null,
//     caps: "on" | "off" | "unknown", message (PAM's own text), messageIsError, error,
//     prompt (a second PAM prompt, "" normally), lastError (outside the lock: fallback used …),
//     releasePending (PAM said yes; the marker stays until the presentation reports the
//     session lock released, which a held unlock delays) }
// There is no unlock action: the session unlocks only when PAM says Success (in the model).
// detail.wantLocked is what the presentation binds WlSessionLock.locked to.
const LOCKED = new Set(["locking", "locked", "checking", "wrong", "lockedOut", "error"]);

export function derive(input, now = Date.now()) {
  const i = input ?? { state: "unlocked" };
  const st = i.state ?? "unlocked";
  const f = i.faillock ?? null;
  const locked = LOCKED.has(st);
  const canSubmit = ["locked", "wrong", "error"].includes(st);
  const lockedUntil = f && f.lockedUntil ? f.lockedUntil : 0;
  const detail = {
    wantLocked: locked, canSubmit, caps: i.caps ?? "unknown",
    attemptsLeft: f ? f.attemptsLeft : null, failures: f ? f.failures : 0, deny: f ? f.deny : null,
    lockedUntil: lockedUntil === Infinity ? -1 : lockedUntil,   // -1: until an administrator resets it
    lockoutText: st !== "lockedOut" ? "" : lockedUntil === Infinity ? "Locked out until the failure count is reset (as root: faillock --reset)"
      : lockedUntil > 0 ? `Locked out until ${hhmm(lockedUntil)} (too many wrong passwords)`
      : "Locked out (too many wrong passwords)",
    message: i.message ?? "", messageIsError: !!i.messageIsError, prompt: i.prompt ?? "",
    error: i.error ?? "", lastError: i.lastError ?? "", releasePending: !!i.releasePending,
    allowEmpty: !!i.allowEmpty,
    hint: hintFor(st, f),
  };
  const level = st === "lockedOut" || st === "error" ? "critical" : st === "wrong" ? "warning" : "normal";
  const c = make(st, level, locked ? "locked" : "", detail);
  c.actions = [
    action("lock", "lock", !locked, { hidden: true, reason: locked ? "already locked" : "" }),
    action("submit", "unlock", canSubmit, { hidden: true, reason: canSubmit ? "" : st === "checking" ? "checking" : st === "lockedOut" ? detail.lockoutText : "not locked" }),
    action("secured", "secured", locked, { arg: { ok: true }, hidden: true }),
    action("secured", "lost", locked, { arg: { ok: false }, hidden: true }),
    action("caps", "caps on", locked, { arg: { on: true }, hidden: true }),
    action("caps", "caps off", locked, { arg: { on: false }, hidden: true }),
    action("capsCheck", "check caps lock", locked, { hidden: true }),
    // The presentation's report that WlSessionLock has let go (after any hold): only then is
    // the marker removed. It unlocks nothing; the model is already unlocked.
    action("released", "released", st === "unlocked" && !!i.releasePending, { hidden: true }),
  ];
  return c;
}

function hintFor(st, f) {
  if (st !== "wrong" || !f || f.attemptsLeft == null) return "";
  if (f.attemptsLeft === 0) return "No attempts left: the next wrong password locks you out.";
  const secs = f.unlockTime ?? 600;
  const span = secs === 0 ? "lockout until reset" : secs < 120 ? `${secs}-second lockout` : `${Math.round(secs / 60)}-minute lockout`;
  return `${f.attemptsLeft} attempt${f.attemptsLeft === 1 ? "" : "s"} left before a ${span}.`;
}

function hhmm(ms) {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

// submit carries the password (free text, never echoed); the rest is exact.
export function validate(c, id, arg) {
  if (id !== "submit") return exact("lock", c, id, arg);
  const a = (c.actions ?? []).find((x) => x.id === "submit");
  if (!a || !a.enabled) return `lock submit is disabled: ${a ? a.reason : "unavailable"}`;
  const minLen = c.detail && c.detail.allowEmpty ? 0 : 1;
  if (!(arg && typeof arg === "object" && !Array.isArray(arg) && typeof arg.password === "string" && arg.password.length >= minLen && arg.password.length <= 4096)) return "submit needs a password";
  return "";
}
