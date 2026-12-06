pragma ComponentBehavior: Bound

import QtQuick
import Quickshell
import Quickshell.Io
import "lib"
import "gvariant.mjs" as G
import "udisks.mjs" as U

// Removable storage, from UDisks2 (Stage 7). It wraps the service and reimplements none of it:
// - Reading: one bounded `gdbus call … GetManagedObjects` (gvariant.mjs parses it, udisks.mjs
//   picks the external volumes), at start and whenever the monitor reports a UDisks2 signal.
//   Reads coalesce: one in flight, at most one more queued.
// - Monitor: `gdbus monitor --system --dest org.freedesktop.UDisks2`, long-lived, a plain
//   signal subscription (busctl monitor needs root on the system bus). If it exits it is
//   restarted after 1, 2, 4 … 60 s, and `monitor` says so (contract level notice) meanwhile.
//   Single-shot timers only: nothing runs at rest.
// - Actions: bounded `gdbus call`s on UDisks2 (mount, unmount, lock, power off, eject). An
//   authorization UDisks2 asks for goes to the session's polkit agent (hyprpolkitagent).
//   Unlock uses `udisksctl unlock --key-file /dev/stdin`: the passphrase is written to its
//   stdin (Command), never on a command line. Then the cleartext filesystem is mounted.
//   Safely remove: unmount and lock everything on the drive, then power it off (or eject).
// - Automount (storage.automount, off by default): a volume that appears while running, is
//   not encrypted, not mounted, and has UDisks2's HintAuto, is mounted once.
// - SHELLF_STORAGE_BUS (an address) replaces the system bus for all of this: the tests' fake
//   UDisks2. Unset in daily use.
Scope {
    id: root
    property bool enabled: true
    required property int processMs
    required property bool automount
    property string skipEnv: ""
    property string bus: Quickshell.env("SHELLF_STORAGE_BUS") || ""
    readonly property int actionMs: 120000   // an authentication prompt may wait on the user

    property var reading: ({ status: "loading" })
    property string busy: ""          // key of the volume an action runs on
    property string busyAction: ""
    property var lastError: null      // { key, action, reason }
    property var unlock: null         // { key, state: "prompt" | "checking" | "retry", error }
    property bool unlockCancelled: false
    readonly property string monitor: mon.status   // starting | ok | restarting | absent
    readonly property string monitorError: mon.error
    property bool readAgain: false
    property var known: null          // keys seen by the previous read (null: none yet)
    property int readGen: 0
    property int actGen: 0

    readonly property var busArgs: bus ? ["--address", bus] : ["--system"]
    readonly property var value: !enabled ? ({
        status: "off", volumes: [], busy: "", busyAction: "", lastError: null, unlock: null,
        monitor: "off", monitorError: "", automount: false, opener: "off",
    }) : Object.assign({}, reading, {
        busy, busyAction, lastError, unlock, monitor, monitorError, automount, opener: opener.status,
    })

    onEnabledChanged: {
        if (!enabled) {
            readGen++;
            actGen++;
            reader.abort();
            actor.abort();
            reading = { status: "loading" };
            busy = "";
            busyAction = "";
            lastError = null;
            unlock = null;
            unlockCancelled = false;
            readAgain = false;
            pendingThen = [];
            known = null;
        }
    }

    function volumeByKey(k) { return (reading.volumes ?? []).find(v => v.key === k) ?? null; }
    function gdbus(args) { return ["gdbus"].concat(args.slice(0, 1), busArgs, args.slice(1)); }

    // ---- Reading
    function read(then) {
        if (!enabled) { if (then) then(); return; }
        if (reader.busy) { readAgain = true; if (then) pendingThen.push(then); return; }
        const gen = readGen;
        reader.run(gdbus(["call", "--dest", "org.freedesktop.UDisks2", "--object-path", "/org/freedesktop/UDisks2",
                "--method", "org.freedesktop.DBus.ObjectManager.GetManagedObjects", "--timeout", "3"]), r => {
            if (!root.enabled || gen !== root.readGen) return;
            if (r.code === 127) root.reading = { status: "unavailable", error: "gdbus is not installed (glib2)" };
            else if (r.timedOut || r.code !== 0) {
                const e = r.timedOut ? `no answer within ${reader.ms} ms` : r.err;
                root.reading = { status: "error", error: /ServiceUnknown|not provided by any \.service|NameHasNoOwner|does not have an owner/i.test(e)
                    ? "UDisks2 is not running (udisks2.service)" : `UDisks2: ${U.reason(e)}` };
            } else {
                try {
                    const vols = U.volumes(G.parse(r.out)[0]);
                    if (root.reading.status !== "ready" || JSON.stringify(vols) !== JSON.stringify(root.reading.volumes))
                        root.reading = { status: "ready", volumes: vols };
                    // The volume of an open unlock prompt is gone (pulled out): close the prompt.
                    if (root.unlock && !vols.some(v => v.key === root.unlock.key)) root.unlock = null;
                    root.maybeAutomount(vols);
                } catch (e) {
                    root.reading = { status: "error", error: `UDisks2: unreadable reply (${e.message})` };
                }
            }
            const queued = root.pendingThen;
            root.pendingThen = [];
            if (then) then();
            if (root.readAgain) {
                root.readAgain = false;
                root.read(queued.length ? () => { for (const t of queued) t(); } : null);
            } else {
                for (const t of queued) t();
            }
        });
    }
    property var pendingThen: []

    function maybeAutomount(vols) {
        const before = known;
        if (!automount || before === null) { known = vols.map(v => v.key); return; }   // never on the first read: only new arrivals
        const nextKnown = [];
        for (const v of vols) {
            if (before.includes(v.key) || v.encrypted || !v.auto || v.mountpoints.length > 0 || !v.fsObject) {
                nextKnown.push(v.key);
                continue;
            }
            if (busy) continue;   // leave out of known so the next read picks it up
            nextKnown.push(v.key);
            console.info(`shellf storage: automount ${v.device}`);
            runAction(v, "mount", [call(v.fsObject, "Filesystem.Mount")], null);
        }
        known = nextKnown;
    }

    // ---- Actions (the contract has already checked id and argument)
    function call(object, method) {
        return gdbus(["call", "--dest", "org.freedesktop.UDisks2", "--object-path", object,
            "--method", `org.freedesktop.UDisks2.${method}`, "@a{sv} {}", "--timeout", String(actionMs / 1000)]);
    }

    function act(id, arg) {
        if (!enabled) return "storage is disabled";
        if (id === "unlockCancel") {
            if (unlock && unlock.state === "checking") {
                unlockCancelled = true;
                actor.abort();
            }
            unlock = null;
            return "";
        }
        const v = volumeByKey(arg.key);
        if (!v) return `no removable volume ${arg.key}`;
        if (id === "open") {
            if (!v.mountpoints || v.mountpoints.length === 0) return `${v.key} is not mounted`;
            return opener.launch([v.mountpoints[0]]);
        }
        if (busy) return `${busy} is busy`;
        if (id === "unlock") { lastError = null; unlock = { key: v.key, state: "prompt", error: "" }; return ""; }
        if (id === "unlockSubmit") return submitUnlock(v, arg.passphrase);
        lastError = null;
        if (id === "mount") return runAction(v, id, [call(v.fsObject, "Filesystem.Mount")], null);
        if (id === "unmount") return runAction(v, id, [call(v.fsObject, "Filesystem.Unmount")], null);
        if (id === "lock") {
            const steps = (v.mountpoints.length ? [call(v.fsObject, "Filesystem.Unmount")] : []).concat([call(v.object, "Encrypted.Lock")]);
            return runAction(v, id, steps, null);
        }
        if (id === "remove") {
            // Everything on the same drive: unmount, lock, then power off (or eject).
            const same = (reading.volumes ?? []).filter(x => x.drive === v.drive);
            const steps = [];
            for (const x of same) if (x.mountpoints.length) steps.push(call(x.fsObject, "Filesystem.Unmount"));
            for (const x of same) if (x.encrypted && x.unlocked) steps.push(call(x.object, "Encrypted.Lock"));
            steps.push(call(v.drive, v.canPowerOff ? "Drive.PowerOff" : "Drive.Eject"));
            return runAction(v, id, steps, null);
        }
        return `unknown storage action ${id}`;
    }

    // Runs argv lists in order; stops at the first failure, whose reason lands in lastError.
    function runAction(v, id, steps, done) {
        if (actor.busy) return "UDisks2 is busy with the previous action";
        const gen = actGen;
        busy = v.key;
        busyAction = id;
        const next = (i) => {
            if (i >= steps.length) { finishAction(v, id, ""); if (done) done(""); return; }
            actor.run(steps[i], r => {
                if (!root.enabled || gen !== root.actGen) return;
                const e = r.timedOut ? `no answer within ${actor.ms / 1000} s` : r.code !== 0 ? U.reason(r.err, id) || `exit ${r.code}` : "";
                if (e) { finishAction(v, id, e); if (done) done(e); return; }
                next(i + 1);
            });
        };
        next(0);
        return "";
    }
    function finishAction(v, id, e) {
        busy = "";
        busyAction = "";
        if (e) {
            lastError = { key: v.key, action: id, reason: e };
            console.warn(`shellf storage: ${id} ${v.device}: ${e}`);
        }
        read();
    }

    function submitUnlock(v, passphrase) {
        if (!unlock || unlock.key !== v.key || unlock.state === "checking") return "no unlock prompt open for this volume";
        if (actor.busy) return "UDisks2 is busy with the previous action";
        const gen = actGen;
        unlockCancelled = false;
        unlock = { key: v.key, state: "checking", error: "" };
        busy = v.key;
        busyAction = "unlock";
        const env = bus ? ["env", `DBUS_SYSTEM_BUS_ADDRESS=${bus}`] : [];
        actor.run(env.concat(["udisksctl", "unlock", "--object-path", v.object.replace(/^\/org\/freedesktop\/UDisks2\//, ""), "--key-file", "/dev/stdin"]), r => {
            if (!root.enabled || gen !== root.actGen) return;
            root.busy = "";
            root.busyAction = "";
            const cancelled = root.unlockCancelled;
            root.unlockCancelled = false;
            const e = r.timedOut ? `no answer within ${actor.ms / 1000} s` : r.code !== 0 ? U.reason(r.err, "unlock") || `exit ${r.code}` : "";
            if (e) {
                // A wrong passphrase: the dialog stays, says so, and clears the field (unless cancelled or vanished).
                if (!cancelled && root.unlock && root.unlock.key === v.key && root.volumeByKey(v.key))
                    root.unlock = { key: v.key, state: "retry", error: e };
                if (!cancelled) console.warn(`shellf storage: unlock ${v.device}: ${e}`);
                return;
            }
            root.unlock = null;
            if (cancelled) {
                root.read();
                return;
            }
            // Then mount what it opened (the reason to unlock it).
            root.read(() => {
                const u = root.volumeByKey(v.key);
                if (u && u.fsObject && u.mountpoints.length === 0) root.runAction(u, "mount", [root.call(u.fsObject, "Filesystem.Mount")], null);
            });
        }, passphrase);
        return "";
    }

    Command {
        id: reader
        ms: root.processMs
    }
    Command {
        id: actor
        ms: root.actionMs + 5000   // gdbus's own --timeout first, this as the backstop
    }
    Tool {
        id: opener
        enabled: root.enabled
        argv: ["xdg-open"]
        ms: root.processMs
        skipEnv: root.skipEnv
        onFailed: (m) => { root.lastError = { key: "", action: "open", reason: m }; }
    }

    // ---- Monitor
    Monitor {
        id: mon
        enabled: root.enabled
        argv: ["gdbus", "monitor"].concat(root.busArgs, ["--dest", "org.freedesktop.UDisks2"])
        label: "gdbus monitor"
        readyPattern: /^Monitoring signals/
        onStarted: root.read()   // read: anything before the subscription
        onLine: (line) => { if (!/^The name .* is owned by/.test(line)) root.read(); }
    }
}
