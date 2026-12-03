pragma ComponentBehavior: Bound

import QtQuick
import Quickshell
import Quickshell.Io
import "lib"
import "normalize.mjs" as N

// Removable storage. UDisks2 does the work (udisksctl, bounded); the list comes from lsblk.
// No polling: re-read on block uevents (`udevadm monitor --udev`: plug, unplug, unlock) and
// on mount-table changes (`findmnt --poll`, which waits on /proc/self/mountinfo), plus after
// each action. LUKS unlock hands off to the terminal, because udisksctl asks for the
// passphrase there; mount, unmount, lock and eject don't need one.
Scope {
    id: root
    required property int processMs
    required property var terminal   // config apps.terminal

    property var reading: ({ status: "loading" })
    property string busy: ""
    property string lastError: ""
    property bool again: false

    readonly property var value: Object.assign({}, reading, { terminal: term.status, busy, lastError })

    function read() {
        if (cmd.busy) { again = true; return; }
        cmd.run(["lsblk", "-J", "-o", "NAME,PATH,LABEL,SIZE,RM,HOTPLUG,TYPE,FSTYPE,MOUNTPOINTS,MODEL"], r => {
            const devs = r.code === 0 && !r.timedOut ? N.parseLsblk(r.out) : null;
            root.reading = devs ? { status: "ready", devices: devs }
                : r.code === 127 ? { status: "unavailable", error: "lsblk is not installed" }
                : { status: "error", error: r.timedOut ? `lsblk: no answer within ${cmd.ms} ms` : `lsblk: ${r.err || "unreadable output"}` };
            if (root.again) { root.again = false; root.read(); }
        });
    }

    function act(id, arg) {
        lastError = "";
        const d = (reading.devices ?? []).find(x => x.path === arg.path || x.disk === arg.path);
        if (!d) return `no removable device ${arg.path}`;
        if (id === "open") return opener.launch([d.mountpoint]);
        if (id === "unlock") return term.launch(["udisksctl", "unlock", "-b", d.path]);
        const argv = id === "mount" ? ["udisksctl", "mount", "-b", d.fsPath]
            : id === "unmount" ? ["udisksctl", "unmount", "-b", d.fsPath]
            : id === "lock" ? ["udisksctl", "lock", "-b", d.path]
            : id === "eject" ? ["udisksctl", "power-off", "-b", d.disk]
            : null;
        if (!argv) return `unknown storage action ${id}`;
        if (run.busy) return "udisksctl is busy";
        busy = arg.path;
        // --no-user-interaction: never block on a polkit prompt (there is no agent yet).
        run.run(argv.concat(["--no-user-interaction"]), r => {
            root.busy = "";
            if (r.code !== 0 || r.timedOut) root.lastError = r.timedOut ? `udisksctl ${id}: no answer within ${run.ms} ms` : `udisksctl ${id}: ${r.err || "exit " + r.code}`;
            root.read();
        });
        return "";
    }

    Component.onCompleted: read()

    Command {
        id: cmd
        ms: root.processMs
    }
    Command {
        id: run
        // Mounting a slow stick or powering off a disk can take a while.
        ms: Math.max(root.processMs, 15000)
    }
    Tool {
        id: term
        onFailed: (m) => { root.lastError = m; }
        argv: root.terminal
        ms: root.processMs
    }
    Tool {
        id: opener
        onFailed: (m) => { root.lastError = m; }
        argv: ["xdg-open"]
        ms: root.processMs
    }
    Process {
        command: ["sh", "-c", 'command -v udevadm >/dev/null 2>&1 || exit 127; exec udevadm monitor --udev --subsystem-match=block']
        running: true
        stdout: SplitParser {
            onRead: line => { if (/^UDEV\s*\[/.test(line)) root.read(); }
        }
    }
    Process {
        command: ["sh", "-c", 'command -v findmnt >/dev/null 2>&1 || exit 127; exec findmnt --poll -n -o ACTION,TARGET']
        running: true
        stdout: SplitParser {
            onRead: line => root.read()
        }
    }
}
