pragma ComponentBehavior: Bound

import QtQuick
import Quickshell
import "lib"

// Session actions through logind: loginctl and systemctl, run bounded. logout, reboot and
// poweroff wait for a confirm, which expires after confirmMs. With dryRun nothing runs: the
// command is logged and recorded in `last`. Every test runs that way.
Scope {
    id: root
    required property int processMs
    required property int confirmMs
    required property bool dryRun

    readonly property var needsConfirm: ["logout", "reboot", "poweroff"]

    // shellf runs as a systemd user unit, outside any logind session (no XDG_SESSION_ID;
    // cgroup user@.service/app.slice), so `loginctl lock-session` with no id has no caller
    // session to act on. Name the user's display session explicitly.
    readonly property string displaySession: 'd=$(loginctl show-user "$(id -un)" -p Display --value) && [ -n "$d" ] || { echo "no graphical session for $(id -un)" >&2; exit 1; }'
    readonly property var commands: ({
        lock: ["sh", "-c", displaySession + '; exec loginctl lock-session "$d"'],
        logout: ["sh", "-c", displaySession + '; exec loginctl terminate-session "$d"'],
        suspend: ["systemctl", "suspend"],
        reboot: ["systemctl", "reboot"],
        poweroff: ["systemctl", "poweroff"],
    })

    property string pending: ""   // waiting for confirm
    property string busy: ""      // its command is running
    property var last: null       // { action, argv, dryRun, ok, error }

    readonly property var value: ({ pending, busy, dryRun, needsConfirm, confirmMs, last })

    Component.onCompleted: if (dryRun) console.info("shellf power: dry run: session actions are logged, not run");

    // The contract has already checked that `id` is listed and enabled.
    function act(id, arg) {
        if (id === "clearError") {
            last = null;
            return "";
        }
        if (id === "cancel") {
            pending = "";
            expiry.stop();
            return "";
        }
        if (id === "confirm") {
            const a = pending;
            pending = "";
            expiry.stop();
            return a ? run(a) : "nothing to confirm";
        }
        if (!commands[id]) return `unknown power action ${id}`;
        if (needsConfirm.includes(id)) {
            pending = id;
            expiry.restart();
            return "";
        }
        return run(id);
    }

    function run(id) {
        if (cmd.busy) return "power action is busy";
        const argv = commands[id];
        if (dryRun) {
            console.info(`shellf power: dry run, not running ${id}: ${JSON.stringify(argv)}`);
            last = { action: id, argv, dryRun: true, ok: true, error: "" };
            return "";
        }
        busy = id;
        cmd.run(argv, r => {
            busy = "";
            const ok = r.code === 0 && !r.timedOut;
            last = { action: id, argv, dryRun: false, ok,
                error: ok ? "" : r.timedOut ? `no answer within ${cmd.ms} ms` : (r.err || `exit ${r.code}`) };
        });
        return "";
    }

    Command {
        id: cmd
        ms: root.processMs
    }
    Timer {
        id: expiry
        interval: root.confirmMs
        onTriggered: root.pending = ""
    }
}
