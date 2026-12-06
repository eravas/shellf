pragma ComponentBehavior: Bound

import QtQuick
import Quickshell
import "lib"
import "apps.mjs" as A

// The shell's launcher. Apps come from Quickshell's DesktopEntries (it watches the XDG
// application dirs, masks Hidden=true, leaves out NoDisplay=true, strips Exec field codes);
// OnlyShowIn, NotShowIn and TryExec, which it doesn't expose, come from lib/desktop-keys.sh
// (bounded; run at start and whenever the list changes) and are applied in apps.mjs.
// Ranking is the contract's (contract/fuzzy.mjs). Launches go through ScopedLaunch, so apps
// get their own scope and survive a restart of the shell; Terminal=true apps run inside
// apps.terminal. apps.launcher (fuzzel) stays available as the `external` action.
Scope {
    id: root
    required property var terminal       // apps.terminal: argv prefix for Terminal=true apps
    required property var externalArgv   // apps.launcher
    required property int processMs
    property string skipEnv: ""
    property string currentDesktop: ""

    property bool open: false
    property string query: ""
    property double openedAt: 0
    property string lastError: ""
    property var last: null              // { id, name, at }

    // Plain copies, read here so every field is a binding dependency.
    readonly property var raw: Array.from(DesktopEntries.applications.values).map(e => ({
        id: e.id, name: e.name, genericName: e.genericName, comment: e.comment, icon: e.icon,
        keywords: Array.from(e.keywords), terminal: e.runInTerminal, command: Array.from(e.command),
        execString: e.execString, workingDirectory: e.workingDirectory,
        actions: Array.from(e.actions).map(a => ({ id: a.id, name: a.name, icon: a.icon, command: Array.from(a.command), execString: a.execString })),
    }))
    property var keys: ({})
    property bool keysRead: false
    property string filterError: ""
    readonly property var desktops: (currentDesktop || Quickshell.env("XDG_CURRENT_DESKTOP") || "").split(":").filter(s => s)
    property bool keysPending: true      // a re-read is due or running (raw changed)
    readonly property var apps: A.apps(raw, keys, desktops, keysPending)

    readonly property var value: ({
        status: keysRead ? "ready" : "loading", apps, filterError, open, query, openedAt, lastError, last,
        external: { status: ext.status, name: ext.name },
    })

    // The contract has already checked id and argument.
    function act(id, arg) {
        if (id === "open") { query = ""; openedAt = Date.now(); open = true; return ""; }
        if (id === "close") { open = false; query = ""; return ""; }
        if (id === "query") { query = arg.text; return ""; }
        if (id === "external") { open = false; query = ""; return ext.launch([]); }
        if (id !== "launch") return `unknown launcher action ${id}`;
        const a = apps.find(x => x.id === arg.id);
        if (!a) return `no app ${arg.id}`;
        const sub = arg.action ? a.actions.find(x => x.id === arg.action) : null;
        if (arg.action && !sub) return `${a.name} has no action ${arg.action}`;
        const argv = a.terminal ? terminal.concat(sub ? sub.command : a.command) : (sub ? sub.command : a.command);
        const name = sub ? `${a.name}: ${sub.name}` : a.name;
        const why = starter.start(a.id, argv, a.workingDirectory, e => {
            root.lastError = e;
            if (!e) root.last = { id: a.id, name, at: Date.now() };
        });
        if (why) return why;
        open = false;
        query = "";
        return "";
    }

    // ---- The keys DesktopEntries doesn't expose. One run at a time; a change during a run
    // queues one more. Coalesced via Qt.callLater so startup + DesktopEntries.values don't double-fork.
    property bool again: false
    property bool keyReadScheduled: false
    function scheduleReadKeys() {
        if (keyReadScheduled) return;
        keyReadScheduled = true;
        Qt.callLater(() => {
            keyReadScheduled = false;
            readKeys();
        });
    }
    onRawChanged: { keysPending = true; scheduleReadKeys(); }
    Component.onCompleted: scheduleReadKeys()
    function readKeys() {
        if (keyCmd.busy) { again = true; return; }
        keyCmd.run(["sh", decodeURIComponent(Qt.resolvedUrl("lib/desktop-keys.sh").toString().replace(/^file:\/\//, ""))], r => {
            if (r.code === 0 && !r.timedOut) {
                root.keys = A.parseKeys(r.out);
                root.filterError = "";
            } else {
                // Not filtered then, and said so (the contract's level goes to notice).
                root.filterError = r.timedOut ? `desktop-keys.sh: no answer within ${keyCmd.ms} ms; OnlyShowIn/NotShowIn/TryExec not applied`
                    : `desktop-keys.sh: ${r.err || "exit " + r.code}; OnlyShowIn/NotShowIn/TryExec not applied`;
            }
            if (root.again) {
                root.again = false;
                root.keysRead = true;
                root.readKeys();
            } else {
                root.keysPending = false;
                root.keysRead = true;
            }
        });
    }

    Command {
        id: keyCmd
        ms: root.processMs
    }
    ScopedLaunch {
        id: starter
        ms: root.processMs
        skipEnv: root.skipEnv
    }
    Tool {
        id: ext
        argv: root.externalArgv
        ms: root.processMs
        skipEnv: root.skipEnv
        onFailed: (m) => { root.lastError = m; }
    }
}
