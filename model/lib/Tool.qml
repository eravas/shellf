import QtQuick
import Quickshell

// A program the shell hands off to (pavucontrol, a terminal, the launcher). One bounded
// `command -v` probe when `argv` is set; launch() runs argv + extra detached, so the
// program outlives nothing of ours and needs no deadline. `status`: loading | ok | absent.
Scope {
    id: root
    required property var argv          // e.g. ["kitty"]; a prefix for launch(extra)
    property int ms: 3000
    property string status: "loading"
    readonly property string name: argv && argv.length ? argv[0] : ""

    function launch(extra) {
        if (status !== "ok") return `${name} is not installed`;
        Quickshell.execDetached(argv.concat(extra ?? []));
        return "";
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
