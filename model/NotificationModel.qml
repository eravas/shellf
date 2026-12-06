pragma ComponentBehavior: Bound

import QtQuick
import Quickshell
import Quickshell.Io
import Quickshell.Services.Notifications
import "lib"
import "markup.mjs" as M
import "history.mjs" as H

// The notification server: Quickshell's NotificationServer owns org.freedesktop.Notifications
// (Notify, CloseNotification, ActionInvoked, NotificationClosed, replaces-id). What this
// adds: popups and their timing, do-not-disturb, the history cap, and who owns the name.
//
// - History is every notification the server tracks. A popup ends after the sender's
//   expire_timeout (ms; 0 = never), else timeoutMs; critical ones never time out. When a
//   popup ends the notification stays in history (no NotificationClosed) unless it is
//   transient. Beyond historyMax the oldest are expired.
// - Do-not-disturb: no popups except critical ones; everything still goes to history.
// - A replacement (replaces-id) updates the entry in place and shows its popup again.
// - Name ownership: Quickshell takes the name if it is free and again whenever its owner
//   leaves, but only logs when it can't. So a bounded `busctl status` asks who owns it, once
//   after start and again on every NameOwnerChanged for it (dbus-monitor, no polling):
//   ourselves → ready; another program (mako) → standby with its name and pid.
// - Saved history (history.mjs): loaded once at start into `restored` (plain entries: no
//   actions, no popups, negative ids), written atomically (FileView, QSaveFile) 1 s after
//   the history changes while we own the name. Transient ones are never written. An
//   unreadable file is moved aside to notifications.json.corrupt-<time> and reported in
//   storeError (contract level notice); the shell starts with an empty history.
Scope {
    id: root
    required property bool enabled
    required property string external
    required property bool dndDefault
    required property int timeoutMs
    required property int historyMax
    required property int popupsMax
    required property int processMs
    required property int readyMs
    required property int savedMax
    required property int savedDays
    required property string stateDir

    readonly property bool swayncEnabled: external === "swaync"
    readonly property bool builtinEnabled: enabled && !swayncEnabled

    property bool dnd: dndDefault
    onDndDefaultChanged: dnd = dndDefault   // the config wins whenever it changes
    onDndChanged: if (dnd) for (const e of entryList()) if (e.urgency !== "critical") e.hide()

    property string owner: "loading"   // loading | self | other | none | error
    property string ownerName: ""
    property string ownerError: ""
    readonly property bool live: swayncEnabled ? swayncMonitor.status !== "absent" : watcher.status !== "absent"   // false: monitor missing

    property bool swayncConnected: false
    property bool swayncTimedOut: false
    property int swayncCount: 0
    property bool swayncDnd: false
    property bool swayncVisible: false
    property bool swayncInhibited: false
    property var swayncQueue: []

    onBuiltinEnabledChanged: {
        if (!builtinEnabled) {
            saveTimer.stop();
            probeAgain = false;
            pendingQueue = [];
            restored = [];
            storeReady = false;
            storeError = "";
            owner = "loading";
            ownerName = "";
            ownerError = "";
        }
    }

    onSwayncEnabledChanged: {
        swayncConnected = false;
        swayncTimedOut = false;
        swayncCount = 0;
        swayncDnd = false;
        swayncVisible = false;
        swayncInhibited = false;
        swayncQueue = [];
    }

    property int revision: 0           // bumped on add/remove so `items` re-reads the list
    readonly property var liveItems: {
        void revision;
        const out = [];
        for (let i = 0; i < entries.count; i++) {
            const o = entries.objectAt(i);
            if (o) out.push(o.snap);
        }
        return out;
    }
    property var restored: []          // from the saved file
    property string storeError: ""
    property bool storeReady: false    // loaded (or nothing to load): saving may start
    readonly property var items: liveItems.concat(H.dropDuplicates(restored, liveItems))

    readonly property var value: {
        const base = { status: "ready", error: "", owner: "", external: "none", dnd: root.dnd, panelOpen: false, items: [], live: root.live, storeError: root.storeError };
        if (root.swayncEnabled) {
            let st = "loading";
            let err = "";
            if (swayncMonitor.status === "absent") {
                st = "unavailable";
                err = swayncMonitor.error || "swaync-client is not installed";
            } else if (root.swayncConnected) {
                st = "ready";
            } else if (root.swayncTimedOut || swayncMonitor.status === "restarting") {
                st = "unavailable";
                err = "swaync is not running";
            }
            return Object.assign(base, {
                status: st, error: err, owner: "swaync", external: "swaync",
                count: root.swayncCount, dnd: root.swayncDnd, panelOpen: root.swayncVisible,
                inhibited: root.swayncInhibited, storeError: "",
            });
        }
        if (!root.builtinEnabled) return Object.assign(base, { status: "off" });
        if (root.owner === "loading") return Object.assign(base, { status: "loading" });
        if (root.owner === "error") return Object.assign(base, { status: "error", error: root.ownerError });
        if (root.owner === "other") return Object.assign(base, { status: "standby", owner: root.ownerName });
        if (root.owner === "none") return Object.assign(base, { status: "error",
            error: "org.freedesktop.Notifications has no owner and shellf did not register it (journal: quickshell.service.notifications)" });
        return Object.assign(base, { owner: "shellf", items: root.items });
    }

    function entryList() {
        const out = [];
        for (let i = 0; i < entries.count; i++) if (entries.objectAt(i)) out.push(entries.objectAt(i));
        return out;
    }

    // The contract has already checked id, argument and enablement.
    function act(id, arg) {
        if (swayncEnabled) {
            if (id === "openPanel") { runSwaync(["swaync-client", "-op", "-sw"]); return ""; }
            if (id === "closePanel") { runSwaync(["swaync-client", "-cp", "-sw"]); return ""; }
            if (id === "dnd") { runSwaync(["swaync-client", arg.on ? "-dn" : "-df", "-sw"]); return ""; }
            if (id === "clear") { runSwaync(["swaync-client", "-C", "-sw"]); return ""; }
            return `unknown notifications action ${id}`;
        }
        if (id === "dnd") { dnd = !!arg.on; return ""; }
        if (id === "clear") {
            // Collect first: each dismiss removes (and destroys) its delegate.
            for (const n of entryList().map(e => e.n)) n.dismiss();
            restored = [];
            return "";
        }
        if (arg.id < 0) {   // a restored entry: only dismiss applies
            if (id !== "dismiss") return `${id} does not apply to a restored notification`;
            restored = restored.filter(r => r.id !== arg.id);
            return "";
        }
        const e = entryList().find(x => x.n.id === arg.id);
        if (!e) return `no notification ${arg.id}`;
        if (id === "dismiss") { e.n.dismiss(); return ""; }
        if (id === "hide") { e.hide(); return ""; }
        if (id === "invoke") {
            const a = Array.from(e.n.actions).find(x => x.identifier === arg.action);
            if (!a) return `notification ${arg.id} has no action ${arg.action}`;
            const resident = e.n.resident;
            a.invoke();             // ActionInvoked; Quickshell dismisses it unless resident
            if (resident) e.hide();
            return "";
        }
        return `unknown notifications action ${id}`;
    }

    // At most popupsMax popups: the oldest go to history.
    function limitPopups() {
        const shown = entryList().filter(e => e.popup).sort((a, b) => b.time - a.time);
        for (const e of shown.slice(root.popupsMax)) e.hide();
    }
    // At most historyMax notifications: restored ones go first (they're older), then expire
    // the oldest live ones, popups last.
    function trimHistory() {
        const all = entryList();
        const room = Math.max(0, root.historyMax - all.length);
        if (restored.length > room) restored = restored.slice().sort((a, b) => b.time - a.time).slice(0, room);
        if (all.length <= root.historyMax) return;
        const order = all.sort((a, b) => (a.popup - b.popup) || (a.time - b.time));
        for (const e of order.slice(0, all.length - root.historyMax)) e.n.expire();
    }

    LazyLoader {
        id: server
        active: root.builtinEnabled
        NotificationServer {
            keepOnReload: true          // a live reload keeps history (they come back as lastGeneration)
            bodySupported: true
            bodyMarkupSupported: true   // b/i/u, sanitized in markup.mjs
            actionsSupported: true
            imageSupported: true        // "icon-static"
            persistenceSupported: true  // history
            onNotification: (n) => { n.tracked = true; }
        }
    }

    Instantiator {
        id: entries
        model: server.item ? server.item.trackedNotifications : null
        onObjectAdded: root.revision++
        onObjectRemoved: root.revision++

        delegate: QtObject {
            id: e
            required property var modelData
            readonly property var n: modelData
            property bool popup: false
            property double time: Date.now()
            readonly property string urgency: n.urgency === NotificationUrgency.Critical ? "critical"
                : n.urgency === NotificationUrgency.Low ? "low" : "normal"
            readonly property var snap: {
                const body = M.sanitize(e.n.body);
                const ic = M.icons(e.n.appIcon, e.n.image);
                return {
                    id: e.n.id, transient: e.n.transient, app: M.plain(e.n.appName, 60), summary: M.plain(e.n.summary),
                    bodyRich: body.rich, bodyText: body.text, urgency: e.urgency,
                    icon: ic.icon, image: ic.image,
                    actions: Array.from(e.n.actions).map(a => ({ id: a.identifier, label: M.plain(a.text, 40) })),
                    resident: e.n.resident, time: e.time, popup: e.popup,
                };
            }

            function show() {
                time = Date.now();
                if (root.dnd && urgency !== "critical") {
                    hide();
                    return;
                }
                popup = true;
                const t = n.expireTimeout;
                const ms = urgency === "critical" || t === 0 ? 0 : t > 0 ? t : root.timeoutMs;
                if (ms > 0) {
                    expiry.interval = Math.min(2147483647, ms);
                    expiry.restart();
                } else {
                    expiry.stop();
                }
                root.limitPopups();
            }
            function hide() {
                popup = false;
                expiry.stop();
                if (n.transient) Qt.callLater(() => { try { if (n) n.expire(); } catch (err) {} }); // never kept in history
            }

            property Timer expiry: Timer { onTriggered: e.hide() }
            // A replacement changes several properties at once; show once, after they settle.
            property Connections watch: Connections {
                target: e.n
                function onSummaryChanged() { Qt.callLater(e.show); }
                function onBodyChanged() { Qt.callLater(e.show); }
                function onUrgencyChanged() { Qt.callLater(e.show); }
                function onActionsChanged() { Qt.callLater(e.show); }
                function onHintsChanged() { Qt.callLater(e.show); }
            }
            Component.onCompleted: {
                if (!n.lastGeneration) show();
                Qt.callLater(root.trimHistory);
            }
        }
    }

    // ---- Saved history.
    readonly property string storePath: builtinEnabled ? `${stateDir}/notifications.json` : ""
    readonly property var storeCfg: ({ savedMax: root.savedMax, savedDays: root.savedDays })
    function restore(text) {
        const r = H.fromFile(text, Date.now(), storeCfg);
        if (!r.error) {
            const initial = H.toFile(r.items, Date.now(), storeCfg);
            if (initial !== null) lastSaved = JSON.stringify(JSON.parse(initial).items);
            restored = r.items;
            storeReady = true;
            Qt.callLater(trimHistory);
            return;
        }
        // Move it aside (kept for a look), report, start empty. Saving starts only once it
        // is out of the way, so the evidence is never overwritten.
        const aside = `${storePath}.corrupt-${Qt.formatDateTime(new Date(), "yyyyMMdd-HHmmss")}`;
        storeCmd.run(["mv", "-f", "--", storePath, aside], m => {
            if (m.code === 0 && !m.timedOut) {
                root.storeError = `${root.storePath} was unreadable (${r.error}); moved to ${aside}, history starts empty`;
                root.storeReady = true;
            } else {
                root.storeError = `${root.storePath} is unreadable (${r.error}) and could not be moved aside (${m.err || "exit " + m.code}); history is not saved`;
            }
            console.warn(`shellf notifications: ${root.storeError}`);
        });
    }
    FileView {
        id: store
        path: root.storePath
        printErrors: false
        atomicWrites: true     // QSaveFile: a temp file renamed over, never a half-written one
        watchChanges: false
        onLoaded: root.restore(text())
        onLoadFailed: (error) => {
            if (error === FileViewError.FileNotFound) { root.storeReady = true; return; }
            root.storeError = `cannot read ${root.storePath} (FileViewError ${error}); history is not saved`;
            console.warn(`shellf notifications: ${root.storeError}`);
        }
        onSaveFailed: (error) => {
            if (root.pendingQueue.length > 0) root.pendingQueue = root.pendingQueue.slice(1);
            root.storeError = `cannot write ${root.storePath} (FileViewError ${error})`;
            console.warn(`shellf notifications: ${root.storeError}`);
        }
        onSaved: {
            if (root.pendingQueue.length > 0) {
                root.lastSaved = root.pendingQueue[0];
                root.pendingQueue = root.pendingQueue.slice(1);
            }
            if (root.storeError.startsWith("cannot write")) root.storeError = "";
        }
    }
    Command {
        id: storeCmd
        ms: root.processMs
    }
    property string lastSaved: ""      // the items part last written, so popup changes don't rewrite
    property var pendingQueue: []
    onItemsChanged: if (storeReady && owner === "self") saveTimer.restart()
    onStoreReadyChanged: if (storeReady && owner === "self") saveTimer.restart()
    onOwnerChanged: if (storeReady && owner === "self") saveTimer.restart()
    Timer {
        id: saveTimer
        interval: 1000           // single shot: one write per burst of changes
        onTriggered: {
            const text = H.toFile(root.items, Date.now(), root.storeCfg);
            if (text === null) return;
            const part = JSON.stringify(JSON.parse(text).items);
            const newest = root.pendingQueue.length > 0 ? root.pendingQueue[root.pendingQueue.length - 1] : root.lastSaved;
            if (part === newest) return;
            root.pendingQueue = root.pendingQueue.concat([part]);
            store.setText(text);
        }
    }

    // ---- Who owns org.freedesktop.Notifications.
    Command {
        id: probeCmd
        ms: root.processMs
    }
    property bool probeAgain: false
    function probe() {
        if (probeCmd.busy) { probeAgain = true; return; }
        // $PPID of this sh is the shell itself (Command's guard execs it). Command's own guard
        // checks for sh only, so busctl is checked here: missing → exit 127 and a plain message.
        // Bounded twice: busctl gives up after 1 s, Command kills it at processMs.
        probeCmd.run(["sh", "-c", 'command -v busctl >/dev/null || { echo "busctl: not installed" >&2; exit 127; }; echo "self=$PPID"; exec busctl --user --timeout=1 --no-pager status org.freedesktop.Notifications'], r => {
            const self = (/^self=(\d+)/m.exec(r.out) ?? [])[1];
            const pid = (/^PID=(\d+)/m.exec(r.out) ?? [])[1];
            const comm = (/^Comm=(.*)$/m.exec(r.out) ?? [])[1] ?? "?";
            if (r.timedOut) { owner = "error"; ownerError = `busctl did not answer within ${probeCmd.ms} ms`; }
            else if (r.code === 0 && pid) {
                owner = pid === self ? "self" : "other";
                ownerName = `${comm} (pid ${pid})`;
            } else if (/NameHasNoOwner|not activatable|No such|no owner/i.test(r.err)) owner = "none";
            else { owner = "error"; ownerError = `cannot tell who owns org.freedesktop.Notifications: ${r.err || `exit ${r.code}`}`; }
            if (probeAgain) { probeAgain = false; probe(); }
        });
    }
    Timer {
        // After start: Quickshell registers the name when the config finishes loading.
        interval: 1000
        running: root.builtinEnabled
        onTriggered: root.probe()
    }
    Monitor {
        id: watcher
        enabled: root.builtinEnabled
        // No sender='org.freedesktop.DBus' in the match: dbus-broker (the live session bus)
        // delivers nothing to a monitor whose rule has both sender= and arg0= (either alone
        // works; dbus-daemon accepts both). A forged signal only causes an extra probe.
        argv: ["dbus-monitor", "--session", "type='signal',interface='org.freedesktop.DBus',member='NameOwnerChanged',arg0='org.freedesktop.Notifications'"]
        label: "dbus-monitor"
        onLine: (line) => { if (/member=NameOwnerChanged/.test(line)) root.probe(); }
    }

    // ---- External swaync bridge (mirror count/dnd/panelOpen without owning D-Bus).
    Command {
        id: swayncCmd
        ms: root.processMs
    }
    function runSwaync(argv) {
        if (!swayncCmd.run(argv, r => {
            if (r.timedOut || r.code !== 0) {
                console.warn(`shellf notifications: swaync-client exited ${r.code}${r.timedOut ? " (timeout)" : r.err ? ": " + r.err : ""}`);
            }
            if (root.swayncQueue.length > 0) {
                const next = root.swayncQueue[0];
                root.swayncQueue = root.swayncQueue.slice(1);
                root.runSwaync(next);
            }
        })) {
            swayncQueue = swayncQueue.concat([argv]);
        }
    }
    Monitor {
        id: swayncMonitor
        enabled: root.swayncEnabled
        argv: ["swaync-client", "-s"]
        label: "swaync-client"
        onStatusChanged: {
            if (status === "absent" || status === "restarting") {
                root.swayncConnected = false;
                root.swayncVisible = false;
            }
        }
        onLine: (line) => {
            let obj = null;
            try { obj = JSON.parse(line); } catch (e) { obj = null; }
            if (!obj || typeof obj !== "object" || typeof obj.count !== "number") return;
            root.swayncCount = Math.max(0, Math.floor(obj.count));
            root.swayncDnd = !!obj.dnd;
            root.swayncVisible = !!obj.visible;
            root.swayncInhibited = !!obj.inhibited;
            root.swayncConnected = true;
            root.swayncTimedOut = false;
        }
    }
    Timer {
        id: swayncDeadline
        interval: root.readyMs
        running: root.swayncEnabled && !root.swayncConnected && swayncMonitor.status !== "absent"
        onTriggered: if (!root.swayncConnected) root.swayncTimedOut = true
    }
}
