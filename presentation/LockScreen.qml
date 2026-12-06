pragma ComponentBehavior: Bound

import QtQuick
import "common"
import Quickshell
import Quickshell.Wayland
import "debug"
import "modes.mjs" as M

// The session lock (ext-session-lock via WlSessionLock). Always instantiated, never behind
// a loader: destroying it while locked would leave the session locked with no client
// (Quickshell does that on purpose; the compositor then shows its lockdead screen).
// `locked` follows the lock contract's wantLocked, or stays true while an unlock is held
// (below); this file never decides to unlock. It reports the compositor's answer back
// (`secured`): granted, or the lock ended without the contract asking (denied, or taken
// away), so the model can fall back to swaylock; and `released` once the lock has really let
// go, so the model removes its marker only then (a crash during a hold re-locks on restart).
// One surface per screen: the time on each, the password field on `focusName`'s screen (or
// the first). The view is the lock skin's (SkinHost.lockSkin: the active skin if it provides
// lock, else plain), loaded by URL, or LockDebug.
//
// Containment (Stage 10c): nothing inside the lock surfaces gets the lock contract, the
// model, this object or WlSessionLock. Every view (LockDebug too) gets `viewContract` (state,
// level, label, detail, actions; invoke() takes only submit, caps, capsCheck), `viewClock`
// (label and detail), `holdHandle` (hold(), release(), the lockShown/unlockRequested
// signals, options) and `ui` (empty, fieldFocused). Since Stage 10d the password field is the
// host's (common/SecretField, drawn over the view's `secretSlot`, styled by `secretStyle`):
// no view holds the password. Their functions close over this file's scope, which JS in a view can't
// reach. tests/skins/lock-escape tries every interface a view is given. This guards against
// mistakes, not attacks: a skin is the owner's code in this process, and any QML can walk the
// item tree, so no API can stop a skin written to attack the shell.
//
// Unlock hold (lock.transitionMaxMs, Stage 10b): when PAM has said yes, a view that called
// `hold.hold()` keeps the screen locked to play a transition, until it calls `hold.release()`
// or `holdMaxMs` passes (a single-shot timer here, whatever the view does), whichever is
// first. The presentation may delay an unlock, never cause one: `locked` is
// `want || armedHold`, where armedHold doesn't read `want` (one path only; see API notes),
// and is set when a lock begins. A new lock request during the hold keeps `want` true.
Scope {
    id: root
    required property var contract   // lock
    required property var clock      // clock contract
    required property var modes
    required property var skinHost
    required property var transitions
    property int holdMaxMs: 0        // lock.transitionMaxMs, already clamped to 0–3000
    property bool allowEmpty: false  // lock.allowEmpty: allow empty submit for pam_fprintd / pam_u2f
    property string focusName: ""

    readonly property bool want: contract.detail.wantLocked
    property string lockedPrimaryName: ""
    readonly property var primaryScreen: {
        const list = Array.from(Quickshell.screens);
        const name = root.lockWanted && root.lockedPrimaryName !== "" ? root.lockedPrimaryName : root.focusName;
        return (name !== "" ? list.find(s => s.name === name) : null) ?? list[0] ?? null;
    }
    readonly property var lockSkin: skinHost.lockSkin
    readonly property string mode: lockSkin ? M.modeFor(modes, "lock", lockSkin.data ? lockSkin.data.ok !== false : true) : "debug"
    readonly property string viewUrl: mode === "skin" && lockSkin ? lockSkin.url : ""

    // ---- What views get (and nothing else).
    QtObject {
        id: viewContract
        readonly property string name: "lock"
        readonly property string state: root.contract.state
        readonly property string level: root.contract.level
        readonly property string label: root.contract.label
        readonly property var detail: root.contract.detail
        readonly property var actions: root.contract.actions.filter(a => ["submit", "caps", "capsCheck"].includes(a.id))
        function invoke(id, arg) {
            if (!["submit", "caps", "capsCheck"].includes(id)) {
                console.warn(`shellf lock: a lock view asked for "${id}", which views can't do`);
                return false;
            }
            return root.contract.invoke(id, arg);
        }
    }
    QtObject {
        id: viewClock
        readonly property string state: root.clock.state
        readonly property string label: root.clock.label
        readonly property var detail: root.clock.detail
    }
    QtObject {
        id: holdHandle
        signal lockShown()
        signal unlockRequested()
        readonly property var options: root.lockSkin && root.lockSkin.options ? root.lockSkin.options : ({})
        readonly property int maxMs: root.holdMaxMs
        // Ask that the next unlock be held for this view's transition (call while locked).
        function hold() { if (!root.want) return; root.viewWantsHold = true; }
        // Let a held unlock go now. Does nothing unless PAM has already said yes.
        function release() { root.releaseUnlock(); }
    }

    property bool viewWantsHold: false
    property bool armed: false
    readonly property bool armedHold: armed && holdMaxMs > 0 && viewWantsHold
    readonly property bool held: armedHold && !want       // for the dump: an unlock is being held now
    readonly property bool lockWanted: want || armedHold
    property int surfacesBuilt: 0
    // We let the lock go exactly when lockWanted turns false (`locked` is only ever it; and
    // lockStateChanged isn't emitted for our own unlock, seen in 0.3.2): the model may remove
    // its marker now, after any hold.
    // Reported only when the model offers it (after a PAM unlock): when the compositor's lock
    // failed and the fallback locker took over, there is no release to report, and the
    // marker stays (fail locked).
    onLockWantedChanged: {
        if (lockWanted) {
            const list = Array.from(Quickshell.screens);
            const chosen = (root.focusName !== "" ? list.find(s => s.name === root.focusName) : null) ?? list[0] ?? null;
            lockedPrimaryName = chosen ? chosen.name : "";
            return;
        }
        lockedPrimaryName = "";
        viewWantsHold = false;
        // Checked after this change's bindings have run (their order is undefined; the
        // contract may not have re-derived yet when lockWanted changes).
        Qt.callLater(() => {
            if (root.lockWanted) return;
            if ((root.contract.actions ?? []).some(a => a.id === "released" && a.enabled)) root.contract.invoke("released", {});
        });
    }
    property double heldSince: 0
    property int lastHoldMs: -1
    property string releasedBy: ""

    function releaseUnlock() {
        if (!armed || want) return;
        lastHoldMs = Date.now() - heldSince;
        console.info(`shellf lock: unlock released by the view after ${lastHoldMs} ms`);
        releasedBy = "view";
        armed = false;
        holdTimer.stop();
    }

    onWantChanged: {
        if (want) {
            holdTimer.stop();
            armed = true;
            return;
        }
        releasedBy = "";
        heldSince = Date.now();
        transitions.unlockAsked();
        holdHandle.unlockRequested();
        if (!armed) return;
        if (armedHold) {
            holdTimer.interval = holdMaxMs;
            holdTimer.restart();
        } else {
            releasedBy = "none";
            lastHoldMs = 0;
            armed = false;
        }
    }
    Timer {
        id: holdTimer
        onTriggered: {
            if (root.want) return;
            // A QML Timer runs on the animation clock and can fire a little early (measured:
            // 31 ms on a 500 ms timer); the deadline is wall time, so wait out the rest.
            const left = root.holdMaxMs - (Date.now() - root.heldSince);
            if (left > 0) { interval = left; restart(); return; }
            console.info(`shellf lock: unlock hold ended by its deadline (${root.holdMaxMs} ms)`);
            root.releasedBy = "deadline";
            root.lastHoldMs = Date.now() - root.heldSince;
            root.armed = false;
        }
    }

    function report() {
        if (!want) return;
        if (lock.secure) contract.invoke("secured", { ok: true });
    }

    WlSessionLock {
        id: lock
        // Through lockWanted, a QML bool that notifies only on a real change, so `locked` is
        // assigned only when it changes.
        locked: root.lockWanted
        onSecureChanged: {
            root.report();
            if (secure) { root.transitions.lockUp(); holdHandle.lockShown(); }
        }
        // Ended without the contract asking: denied while locking, or taken away later.
        onLockStateChanged: if (!locked && root.want) root.contract.invoke("secured", { ok: false })

        WlSessionLockSurface {

            FrameProbe { name: "lock" }   // frames rendered, for the idle test (FrameMeter)
            id: surf
            color: "black"
            Component.onCompleted: root.surfacesBuilt++
            readonly property bool primary: !!screen && screen === root.primaryScreen
            // What the view knows of the field (Stage 10d): never its text.
            QtObject {
                id: fieldUi
                readonly property bool empty: field.empty
                readonly property bool fieldFocused: field.activeFocus
            }
            readonly property var view: skinView.status === Loader.Ready ? skinView.item : debugView.item
            Loader {
                id: debugView
                anchors.fill: parent
                active: root.viewUrl === "" || skinView.status === Loader.Error
                sourceComponent: LockDebug {
                    contract: viewContract
                    clock: viewClock
                    primary: surf.primary
                    ui: fieldUi
                }
            }
            Loader {
                id: skinView
                anchors.fill: parent
                readonly property string url: root.viewUrl
                onUrlChanged: load()
                Component.onCompleted: load()
                function load() {
                    if (url === "") { setSource(""); return; }
                    setSource(url, { contract: viewContract, clock: viewClock, skin: root.lockSkin.data, primary: surf.primary, hold: holdHandle, ui: fieldUi });
                }
                Binding { target: skinView.item; property: "primary"; value: surf.primary; when: skinView.status === Loader.Ready }
                onStatusChanged: if (status === Loader.Error) console.warn(`shellf lock: ${url} failed to load; using the debug view`)
            }
            // The password field (Stage 10d: common/SecretField), the host's, over the view's
            // `secretSlot` on the primary screen. Enter submits (PAM runs only now), Esc
            // clears it without touching PAM; a letter typed reports Caps Lock. A state change
            // (wrong, lockout over …) empties and refocuses it.
            SecretField {
                id: field
                slot: surf.primary && surf.view ? surf.view.secretSlot ?? null : null
                style: surf.view ? surf.view.secretStyle ?? ({}) : ({})
                clearOnEsc: true
                readOnly: !root.contract.detail.canSubmit
                onSubmitted: {
                    const needText = !root.allowEmpty || (root.contract.detail.prompt ?? "") !== "";
                    if (!root.contract.detail.canSubmit || (needText && field.empty)) return;
                    root.contract.invoke("submit", { password: field.take() });
                }
                onCapsKey: root.contract.invoke("capsCheck", {})
                onCapsSeen: (on) => { if ((on ? "on" : "off") !== root.contract.detail.caps) root.contract.invoke("caps", { on }); }
                readonly property string st: root.contract.state
                onStChanged: {
                    if (st === "unlocked" || st === "wrong" || st === "error" || st === "lockedOut") field.text = "";
                    if (surf.primary && st !== "unlocked") field.forceActiveFocus();
                }
                Component.onCompleted: if (surf.primary) field.forceActiveFocus()
                Connections {
                    target: surf
                    function onPrimaryChanged() { Qt.callLater(() => { if (surf.primary) field.forceActiveFocus(); }); }
                }
            }
        }
    }

    // A live reload, or a restart that took over the lock: the lock may already be secure
    // when the model asks for it, so secureChanged won't come; say so when it asks.
    Connections {
        target: root.contract
        function onStateChanged() { if (root.contract.state === "locking") Qt.callLater(root.report); }
    }
    Component.onCompleted: { armed = want; Qt.callLater(report); }

    function snapshot() {
        return { view: viewUrl === "" ? "debug" : viewUrl.split("/").slice(-1)[0], skin: lockSkin ? lockSkin.name : "debug",
            holdMaxMs, viewHolds: viewWantsHold, armed, held, locked: lock.locked, lastHoldMs, releasedBy, surfacesBuilt };
    }
}
