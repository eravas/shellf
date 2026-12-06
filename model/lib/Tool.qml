import QtQuick
import Quickshell
import Quickshell.Io

// A program the shell hands off to (pavucontrol, a terminal, xdg-open). One bounded
// `command -v` probe when `argv` is set (and `enabled` is true). launch() starts argv +
// extra in its own systemd scope (ScopedLaunch), so it survives a restart of shellf. A
// failure that shows up after launch() returned (systemd-run missing or refusing) comes as
// failed(message): the model puts it in its contract. `status`: loading | ok | absent.
Scope {
    id: root
    required property var argv          // e.g. ["kitty"]; a prefix for launch(extra)
    property int ms: 3000
    property bool enabled: true
    property string skipEnv: ""
    property string status: "loading"
    readonly property string name: argv && argv.length ? argv[0] : ""
    property string probedName: ""
    property string inFlightName: ""
    property bool probing: false
    property bool probeAgain: false
    signal failed(string message)

    function launch(extra) {
        if (status !== "ok") return `${name} is not installed`;
        return starter.start(name, argv.concat(extra ?? []), "", e => { if (e) root.failed(e); });
    }

    ScopedLaunch {
        id: starter
        ms: root.ms
        skipEnv: root.skipEnv
    }

    // Deferred: probe() writes `status`, and a binding that reads `name` (and so `argv`)
    // would otherwise see `status` change inside its own evaluation (a binding loop).
    onArgvChanged: Qt.callLater(probe)
    onEnabledChanged: if (enabled) Qt.callLater(probe)
    Component.onCompleted: Qt.callLater(probe)
    function probe() {
        if (!enabled) return;
        if (!name) { probedName = ""; status = "absent"; return; }
        if (name === probedName && status !== "loading" && !probing) return;
        if (probing) { probeAgain = true; status = "loading"; return; }
        status = "loading";
        probing = true;
        inFlightName = name;
        probeProc.command = ["sh", "-c", 'command -v "$1" >/dev/null 2>&1', "sh", name];
        probeProc.running = true;
        probeDeadline.restart();
    }

    Process {
        id: probeProc
        onExited: (code) => {
            probeDeadline.stop();
            probeKill.stop();
            const tested = root.inFlightName;
            root.probing = false;
            if (root.probeAgain || tested !== root.name) {
                root.probeAgain = false;
                root.probe();
                return;
            }
            root.probedName = tested;
            root.status = code === 0 ? "ok" : "absent";
        }
    }
    Timer {
        id: probeDeadline
        interval: root.ms
        onTriggered: {
            probeProc.running = false;
            probeKill.restart();
        }
    }
    Timer {
        id: probeKill
        interval: 1000
        onTriggered: probeProc.signal(9)
    }
}
