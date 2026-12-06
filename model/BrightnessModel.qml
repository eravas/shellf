pragma ComponentBehavior: Bound

import QtQuick
import Quickshell
import Quickshell.Io
import "lib"
import "normalize.mjs" as N
import "levels.mjs" as L

// The backlight, through brightnessctl (bounded runs). No polling: `udevadm monitor`
// (long-running, kernel uevents only) reports every brightness change, since the kernel
// emits a `change` uevent on each sysfs write (backlight.c, backlight_generate_event), and
// each one triggers a re-read. Without udevadm, it re-reads only after its own actions.
// The floor is 1 %, so a step down never blanks the panel.
// Levels (Stage 10c): `set {percent}` and `step {delta}` share one path, setPercent(): one
// `brightnessctl set` in flight, only the newest target waiting (LatestWins), a re-read after.
Scope {
    id: root
    required property int processMs

    property var reading: ({ status: "loading" })
    property string lastError: ""
    property bool again: false   // a change arrived while a read was running

    readonly property var value: Object.assign({}, reading, { live: watch.running, lastError })

    function read() {
        if (cmd.busy) { again = true; return; }
        const argv = ["brightnessctl", "-m", "--class=backlight", "info"];
        cmd.run(argv, r => {
            const b = r.code === 0 && !r.timedOut ? N.parseBrightnessctl(r.out) : null;
            if (b) root.reading = Object.assign({ status: "ready" }, b);
            else if (r.code === 127) root.reading = { status: "unavailable", error: "brightnessctl is not installed" };
            else if (r.code === 0) root.reading = { status: "unavailable", error: "no backlight device (brightnessctl lists none)" };
            else root.reading = { status: "error", error: r.timedOut ? `brightnessctl: no answer within ${cmd.ms} ms` : `brightnessctl: ${r.err || "exit " + r.code}` };
            if (root.again) { root.again = false; root.read(); }
        });
    }

    function act(id, arg) {
        lastError = "";
        if (id === "retry") {
            read();
            return "";
        }
        if (id !== "step" && id !== "set") return `unknown brightness action ${id}`;
        if (reading.status !== "ready") return "brightness isn't ready";
        return setPercent(id === "set" ? arg.percent : L.stepTarget(reading.percent, arg.delta, L.BRIGHTNESS));
    }

    // The one write path for the level, from `set` and from `step`.
    function setPercent(p) {
        levelWriter.submit(p);
        return "";
    }
    LatestWins {
        id: levelWriter
        writer: (t, done) => {
            const dev = root.reading.device;
            if (!dev) { root.lastError = "brightnessctl: no backlight device"; done(); return; }
            const argv = ["brightnessctl", "-m", "--class=backlight", "-d", dev, "set", `${t}%`];
            if (!set.run(argv, r => {
                if (r.code !== 0 || r.timedOut) root.lastError = r.timedOut ? `brightnessctl set: no answer within ${set.ms} ms` : `brightnessctl set: ${r.err || "exit " + r.code}`;
                done();
            })) { root.lastError = "brightnessctl set is busy"; done(); }
        }
        onSettled: root.read()
    }

    Component.onCompleted: read()

    Command {
        id: cmd
        ms: root.processMs
    }
    Command {
        id: set
        ms: root.processMs
    }
    Monitor {
        id: watch
        enabled: root.reading.status === "ready" || root.reading.status === "loading"
        argv: ["udevadm", "monitor", "--kernel", "--subsystem-match=backlight"]
        label: "udevadm monitor"
        onLine: (line) => { if (N.isBacklightChange(line)) root.read(); }
    }
}
