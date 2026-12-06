pragma ComponentBehavior: Bound

import QtQuick
import Quickshell
import Quickshell.Io

// Long-lived line-oriented monitor process (gdbus monitor, udevadm monitor, dbus-monitor)
// with a `command -v` guard and exponential restart backoff (1, 2, 4 ... 60 s; reset after
// 30 s stable run). Uses a single-shot Timer only: nothing polls at rest.
Scope {
    id: root
    required property var argv
    property bool enabled: true
    property string label: argv && argv.length > 0 ? argv[0] : "monitor"
    // Optional RegExp: if set, status turns "ok" when a stdout line matches (and that header
    // line is not forwarded via `line`). Otherwise status turns "ok" on process start.
    property var readyPattern: null

    signal started()
    signal line(string text)

    property string status: "starting"   // starting | ok | restarting | absent
    property string error: ""
    property int backoffMs: 1000
    property double startedAt: 0
    property int runGen: 0
    property int activeGen: 0
    property var errLines: []
    readonly property bool running: proc.running

    readonly property string guard: 'command -v "$1" >/dev/null 2>&1 || exit 127; exec "$@"'

    onEnabledChanged: {
        if (!enabled) {
            runGen++;
            restart.stop();
            proc.running = false;
            errLines = [];
            status = "starting";
            error = "";
            backoffMs = 1000;
        } else if (!proc.running && !restart.running) {
            errLines = [];
            status = "starting";
            proc.running = true;
        }
    }

    Process {
        id: proc
        running: root.enabled
        command: ["sh", "-c", root.guard, "sh"].concat(root.argv)
        stdout: SplitParser {
            onRead: (text) => {
                if (root.readyPattern && root.readyPattern.test(text)) {
                    root.status = "ok";
                    root.error = "";
                    return;
                }
                root.line(text);
            }
        }
        stderr: SplitParser {
            onRead: (text) => {
                const s = text.trim();
                if (s) root.errLines = root.errLines.slice(-19).concat([s]);
            }
        }
        onStarted: {
            root.activeGen = ++root.runGen;
            root.errLines = [];
            root.startedAt = Date.now();
            if (!root.readyPattern) {
                root.status = "ok";
                root.error = "";
            }
            root.started();
        }
        onExited: (code) => {
            if (!root.enabled || root.activeGen !== root.runGen) return;
            if (code === 127) {
                root.status = "absent";
                root.error = `${root.label} is not installed: changes aren't followed`;
                return;
            }
            if (Date.now() - root.startedAt > 30000) root.backoffMs = 1000;
            const detail = root.errLines.length > 0 ? ": " + root.errLines[0] : "";
            root.status = "restarting";
            root.error = `${root.label} exited (${code}${detail}); restarting in ${root.backoffMs / 1000} s`;
            console.warn(`shellf monitor: ${root.error}`);
            restart.interval = root.backoffMs;
            restart.restart();
            root.backoffMs = Math.min(60000, root.backoffMs * 2);
        }
    }

    Timer {
        id: restart
        onTriggered: if (root.enabled) proc.running = true
    }
}
