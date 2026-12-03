import QtQuick
import Quickshell

// A program the shell hands off to (pavucontrol, a terminal, xdg-open). One bounded
// `command -v` probe when `argv` is set. launch() starts argv + extra in its own systemd
// scope (ScopedLaunch), so it survives a restart of shellf. A failure that shows up after
// launch() returned (systemd-run missing or refusing) comes as failed(message): the
// model puts it in its contract. `status`: loading | ok | absent.
Scope {
    id: root
    required property var argv          // e.g. ["kitty"]; a prefix for launch(extra)
    property int ms: 3000
    property string status: "loading"
    readonly property string name: argv && argv.length ? argv[0] : ""
    signal failed(string message)

    function launch(extra) {
        if (status !== "ok") return `${name} is not installed`;
        return starter.start(name, argv.concat(extra ?? []), "", e => { if (e) root.failed(e); });
    }

    ScopedLaunch {
        id: starter
        ms: root.ms
    }

    // Deferred: probe() writes `status`, and a binding that reads `name` (and so `argv`)
    // would otherwise see `status` change inside its own evaluation (a binding loop).
    onArgvChanged: Qt.callLater(probe)
    Component.onCompleted: Qt.callLater(probe)
    function probe() {
        if (!name) { status = "absent"; return; }
        status = "loading";
        cmd.run(["sh", "-c", 'command -v "$1"', "sh", name], r => { root.status = r.code === 0 ? "ok" : "absent"; });
    }

    Command {
        id: cmd
        ms: root.ms
    }
}
