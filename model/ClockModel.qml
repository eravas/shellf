import QtQuick
import Quickshell

// Minute-precision clock. SystemClock fires on the minute boundary (verified in source),
// so `value` changes once a minute and never in between.
Scope {
    SystemClock {
        id: clock
        precision: SystemClock.Minutes
    }

    readonly property var value: {
        const d = clock.date;
        if (!d) return { status: "loading" };
        return {
            status: "ready",
            year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate(), weekday: d.getDay(),
            hours: d.getHours(), minutes: d.getMinutes(),
        };
    }
}
