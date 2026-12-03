import QtQuick
import Quickshell

// Minute-precision clock. SystemClock fires on the minute boundary, but its QTimer is
// coarse and it reports the *target* minute when the timer fires within ±500 ms of it
// (clock.cpp, 0.3.2), so it can show a minute up to 0.5 s before it starts. We hold such
// an early minute with one single-shot Timer until just after the boundary, so the label
// flips 0–0.5 s late instead of early. Nothing runs between minutes. (A running single-shot
// Timer causes no wakeups until it fires: measured, see architecture.md "API notes".)
Scope {
    id: root

    // How far past the boundary to publish an early tick.
    readonly property int lateMarginMs: 50

    property var shown: null // JS Date of the minute on display

    // Debug trace of every tick and hold decision, for the minute-flip timing. Off unless
    // enabled: `qs -p <dir> --log-rules "shellf.clock.debug=true"`. One line per event,
    // so at most a few per minute; nothing is logged between minutes.
    LoggingCategory {
        id: trace
        name: "shellf.clock"
        defaultLogLevel: LoggingCategory.Info
    }

    // "<event> at HH:mm:ss.zzz, offset ±N ms from HH:mm:00 → <decision>". The offset is
    // wall time minus the minute's start: negative = before the boundary.
    function note(event, minute, now, decision) {
        const p = (n, w) => String(n).padStart(w, "0");
        const t = d => `${p(d.getHours(), 2)}:${p(d.getMinutes(), 2)}`;
        const off = now.getTime() - minute.getTime();
        console.debug(trace, `${event} at ${t(now)}:${p(now.getSeconds(), 2)}.${p(now.getMilliseconds(), 3)}, `
            + `offset ${off >= 0 ? "+" : ""}${off} ms from ${t(minute)}:00 → ${decision}`);
    }

    // SystemClock changed: show its minute now, or hold it if that minute hasn't started.
    function consider() {
        const d = clock.date;
        if (!d) return;
        const now = new Date();
        const early = d.getTime() - now.getTime();
        if (early > 0) {
            arm(early);
            note("tick", d, now, `hold ${hold.interval} ms`);
        } else {
            hold.stop();
            shown = d;
            note("tick", d, now, "show");
        }
    }

    function arm(ms) {
        hold.interval = ms + lateMarginMs;
        hold.restart();
    }

    // Hold ended: show the wall clock's current minute, not the held value, so a clock
    // change during the hold (NTP step, resume) is not overwritten by a stale minute.
    function release() {
        const now = new Date();
        // If the timer itself fired early, the held minute still hasn't started: wait again.
        // More than 1 s early means the wall clock stepped back; show it as it is.
        const early = clock.date.getTime() - now.getTime();
        if (early > 0 && early <= 1000) {
            arm(early);
            note("hold fired", clock.date, now, `early, hold again ${hold.interval} ms`);
            return;
        }
        const minute = new Date(now.getTime());
        minute.setSeconds(0, 0);
        shown = minute;
        note("hold fired", clock.date, now, early > 0 ? `wall clock stepped back; show ${minute.toTimeString().slice(0, 5)}`
                                                      : `show ${minute.toTimeString().slice(0, 5)}`);
    }

    SystemClock {
        id: clock
        precision: SystemClock.Minutes
        onDateChanged: root.consider()
    }

    Timer {
        id: hold
        repeat: false
        onTriggered: root.release()
    }

    Component.onCompleted: consider()

    readonly property var value: {
        const d = shown;
        if (!d) return { status: "loading" };
        return {
            status: "ready",
            year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate(), weekday: d.getDay(),
            hours: d.getHours(), minutes: d.getMinutes(),
        };
    }
}
