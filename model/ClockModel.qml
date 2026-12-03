import QtQuick
import Quickshell

// Minute-precision clock. SystemClock fires on the minute boundary, but its QTimer is
// coarse and it reports the *target* minute when the timer fires within ±500 ms of it
// (clock.cpp, 0.3.2), so it can show a minute up to 0.5 s before it starts. We hold such
// an early minute with one single-shot Timer until just after the boundary, so the label
// flips 0–0.5 s late instead of early. Nothing runs between minutes.
Scope {
    id: root

    // How far past the boundary to publish an early tick.
    readonly property int lateMarginMs: 50

    property var shown: null // JS Date of the minute on display

    function consider() {
        const d = clock.date;
        if (!d) return;
        const early = d.getTime() - Date.now();
        if (early > 0) {
            hold.interval = early + lateMarginMs;
            hold.restart();
        } else {
            hold.stop();
            shown = d;
        }
    }

    SystemClock {
        id: clock
        precision: SystemClock.Minutes
        onDateChanged: root.consider()
    }

    Timer {
        id: hold
        repeat: false
        // Re-checks rather than trusting its own accuracy: if it too fires early, it re-arms.
        onTriggered: root.consider()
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
