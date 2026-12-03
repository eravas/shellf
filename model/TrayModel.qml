pragma ComponentBehavior: Bound

import QtQuick
import Quickshell
import Quickshell.Io
import Quickshell.Services.SystemTray
import "lib"

// The SNI tray host. Quickshell's SystemTray registers org.kde.StatusNotifierWatcher if the
// name is free, then registers a host with whichever watcher owns it. Items arrive by D-Bus
// signals; no polling.
//
// Quickshell exposes no watcher/host failure to QML (it only logs), so once, after startup,
// a bounded `busctl` probe asks the watcher whether a host is registered. That turns "the
// tray silently shows nothing" into an explicit `error`.
Scope {
    id: root
    required property int readyMs      // when to probe (registration is asynchronous)
    required property int processMs    // bound on the probe itself

    // Items, keyed `<id>#<n>` (n counts repeats of the same id), so a stale key from the
    // presentation fails explicitly instead of hitting another item.
    readonly property var live: Array.from(SystemTray.items.values)
    readonly property var keyed: {
        const seen = {};
        return live.map(it => {
            const n = seen[it.id] = (seen[it.id] ?? 0) + 1;
            return { key: `${it.id}#${n}`, item: it };
        });
    }

    property string watcher: "loading"   // loading | ok | error
    property string watcherError: ""

    readonly property var value: {
        const items = keyed.map(k => ({
            key: k.key,
            id: k.item.id,
            title: k.item.title,
            status: k.item.status === Status.NeedsAttention ? "needsAttention"
                  : k.item.status === Status.Passive ? "passive" : "active",
            icon: k.item.icon,
            tooltip: k.item.tooltipTitle,
            hasMenu: k.item.hasMenu,
            onlyMenu: k.item.onlyMenu,
        }));
        if (watcher === "error") return { status: "error", error: watcherError, items };
        // Items can arrive before the probe answers; that alone proves the host works.
        if (watcher === "loading" && items.length === 0) return { status: "loading", items };
        return { status: "ready", items };
    }

    // Runs an action on one item. The contract has already checked id, key and enablement.
    function act(key, id, arg) {
        const k = keyed.find(x => x.key === key);
        if (!k) return `no tray item ${key}`;
        if (id === "activate") k.item.activate();
        else if (id === "secondaryActivate") k.item.secondaryActivate();
        else if (id === "scroll") k.item.scroll(arg.delta, !!arg.horizontal);
        else if (id === "menu") k.item.display(arg.window, arg.x, arg.y);
        else return `unknown tray action ${id}`;
        return "";
    }

    Timer {
        interval: Math.min(1500, root.readyMs)
        running: true
        onTriggered: { probe.running = true; probeDeadline.restart(); }
    }
    Process {
        id: probe
        // busctl gives up at half the deadline, so its own error normally wins the race.
        command: ["busctl", "--user", `--timeout=${Math.max(1, Math.floor(root.processMs / 2000))}`, "get-property",
                  "org.kde.StatusNotifierWatcher", "/StatusNotifierWatcher",
                  "org.kde.StatusNotifierWatcher", "IsStatusNotifierHostRegistered"]
        stdout: StdioCollector { id: probeOut }
        stderr: StdioCollector { id: probeErr }
        onExited: (code) => {
            if (!probeDeadline.running) return; // killed by the deadline, which set the error
            probeDeadline.stop();
            if (code === 0 && probeOut.text.trim() === "b true") { root.watcher = "ok"; return; }
            root.watcher = "error";
            root.watcherError = code === 0
                ? "StatusNotifierWatcher has no host registered"
                : `no StatusNotifierWatcher on the session bus (busctl: ${probeErr.text.trim() || "exit " + code})`;
        }
    }
    Timer {
        id: probeDeadline
        interval: root.processMs
        onTriggered: {
            probe.running = false;
            root.watcher = "error";
            root.watcherError = `StatusNotifierWatcher probe did not answer within ${root.processMs} ms`;
        }
    }
}
