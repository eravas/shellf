// The clock's tick decisions (Stage 10e: out of ClockModel.qml so they can be tested with a
// fake clock). Pure: times are epoch ms, minutes are local wall-clock minutes. No Qt.
// The minute itself is scheduled by Quickshell's SystemClock; what shellf computes is the
// delay from an early tick to the boundary (the hold), below.
//
// Quickshell's SystemClock (minutes precision) reports the *target* minute when its coarse
// QTimer fires within ±500 ms of the boundary, so a tick can name a minute that hasn't
// started. ClockModel then holds it with one single-shot Timer until just after the
// boundary: the label flips 0–0.5 s late, never early. Nothing runs between minutes.

// The start of the local minute containing `ms`. Local, not UTC: a zone whose offset isn't
// a whole number of minutes has its boundaries off UTC's. Subtracted from the instant, not
// set with setSeconds(0, 0): that resolves the local time again, and in the hour a DST
// change repeats it picks the first occurrence, an hour early (found by the node test).
export function minuteStart(ms) {
  const d = new Date(ms);
  return ms - (d.getSeconds() * 1000 + d.getMilliseconds());
}

// SystemClock ticked with `tickMs` (the minute it reports). → { show: ms } to display that
// minute now, or { holdMs } to wait (the minute starts in the future) and then call
// release().
export function onTick(tickMs, nowMs, marginMs) {
  const early = tickMs - nowMs;
  if (early > 0 && early <= 1000) return { holdMs: early + marginMs };
  if (early > 1000) return { show: minuteStart(nowMs) };
  return { show: tickMs };
}

// The hold timer fired. A timer can fire early: still ≤ 1 s before the reported minute →
// hold again. More than 1 s early means the wall clock stepped back (NTP, a manual change):
// show the wall clock as it is. Otherwise show the wall clock's minute (not the held one),
// so a jump during the hold (resume from suspend, an NTP step forward) isn't overwritten by
// a stale minute.
export function onRelease(tickMs, nowMs, marginMs) {
  const early = tickMs - nowMs;
  if (early > 0 && early <= 1000) return { holdMs: early + marginMs };
  return { show: minuteStart(nowMs), steppedBack: early > 0 };
}
