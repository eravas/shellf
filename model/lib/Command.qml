import QtQuick
import Quickshell
import Quickshell.Io

// One bounded command at a time: run(argv, cb) calls cb({ code, out, err, timedOut, ms }).
// Process has no timeout, so a single-shot Timer sends SIGTERM at `ms` and SIGKILL 1 s
// later. Every argv goes through `sh` with a `command -v` guard: a missing program exits
// 127 with "<name>: not installed" instead of Process's FailedToStart path, which only
// logs a warning and never emits `exited` (process.cpp, 0.3.2).
Scope {
    id: root
    property int ms: 3000
    // In flight from run() until the callback is called. Not `proc.running`: Process emits
    // runningChanged only after `exited` (process.cpp), so a binding on it still reads true
    // inside the callback, and a chained run() from there would be refused.
    readonly property bool busy: cb !== null

    property var cb: null
    property double t0: 0
    property bool timedOut: false

    readonly property string guard: 'command -v "$1" >/dev/null 2>&1 || { echo "$1: not installed" >&2; exit 127; }; exec "$@"'

    function run(argv, callback) {
        if (busy) return false;
        cb = callback;
        timedOut = false;
        t0 = Date.now();
        proc.command = ["sh", "-c", guard, "sh"].concat(argv);
        proc.running = true;
        deadline.restart();
        return true;
    }

    function finish(r) {
        deadline.stop();
        kill.stop();
        const f = cb;
        cb = null;
        if (f) f(r);
    }

    Process {
        id: proc
        stdout: StdioCollector { id: out }
        stderr: StdioCollector { id: err }
        // `text` is final here: the collectors get streamEnded() before `exited` (API notes).
        onExited: (code) => root.finish({ code, out: out.text, err: err.text.trim(), timedOut: root.timedOut, ms: Date.now() - root.t0 })
    }
    Timer {
        id: deadline
        interval: root.ms
        onTriggered: {
            root.timedOut = true;
            proc.running = false; // SIGTERM; `exited` follows and reports timedOut
            kill.restart();
        }
    }
    Timer {
        id: kill
        interval: 1000
        onTriggered: proc.signal(9)
    }
}
