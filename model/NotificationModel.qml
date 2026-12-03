pragma ComponentBehavior: Bound

import QtQuick
import Quickshell
import Quickshell.Io
import Quickshell.Services.Notifications
import "lib"
import "markup.mjs" as M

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
Scope {
    id: root
    required property bool enabled
    required property bool dndDefault
    required property int timeoutMs
    required property int historyMax
    required property int popupsMax
    required property int processMs

    property bool dnd: dndDefault
    onDndDefaultChanged: dnd = dndDefault   // the config wins whenever it changes
    onDndChanged: if (dnd) for (const e of entryList()) if (e.urgency !== "critical") e.hide()

    property string owner: "loading"   // loading | self | other | none | error
    property string ownerName: ""
    property string ownerError: ""
    property bool live: true           // false: dbus-monitor missing, ownership read once

    property int revision: 0           // bumped on add/remove so `items` re-reads the list
    readonly property var items: {
        void revision;
        const out = [];
        for (let i = 0; i < entries.count; i++) {
            const o = entries.objectAt(i);
            if (o) out.push(o.snap);
        }
        return out;
    }

    readonly property var value: {
        const base = { status: "ready", error: "", owner: "", dnd: root.dnd, items: [], live: root.live };
        if (!root.enabled) return Object.assign(base, { status: "off" });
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
        if (id === "dnd") { dnd = !!arg.on; return ""; }
        if (id === "clear") {
            // Collect first: each dismiss removes (and destroys) its delegate.
            for (const n of entryList().map(e => e.n)) n.dismiss();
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
    // At most historyMax notifications: expire the oldest, popups last.
    function trimHistory() {
        const all = entryList();
        if (all.length <= root.historyMax) return;
        const order = all.sort((a, b) => (a.popup - b.popup) || (a.time - b.time));
        for (const e of order.slice(0, all.length - root.historyMax)) e.n.expire();
    }

    LazyLoader {
        id: server
        active: root.enabled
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
                    id: e.n.id, app: M.plain(e.n.appName, 60), summary: M.plain(e.n.summary),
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
                    expiry.interval = ms;
                    expiry.restart();
                } else {
                    expiry.stop();
                }
                root.limitPopups();
            }
            function hide() {
                popup = false;
                expiry.stop();
                if (n.transient) Qt.callLater(() => n.expire()); // never kept in history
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
        running: root.enabled
        onTriggered: root.probe()
    }
    Process {
        id: watcher
        running: root.enabled
        // No sender='org.freedesktop.DBus' in the match: dbus-broker (the live session bus)
        // delivers nothing to a monitor whose rule has both sender= and arg0= (either alone
        // works; dbus-daemon accepts both). A forged signal only causes an extra probe.
        command: ["sh", "-c", "command -v dbus-monitor >/dev/null || exit 127; exec dbus-monitor --session \"type='signal',interface='org.freedesktop.DBus',member='NameOwnerChanged',arg0='org.freedesktop.Notifications'\""]
        stdout: SplitParser {
            onRead: (line) => { if (/member=NameOwnerChanged/.test(line)) root.probe(); }
        }
        onExited: (code) => { if (root.enabled) root.live = false; }
    }
}
