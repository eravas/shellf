pragma ComponentBehavior: Bound

import QtQuick
import "common"
import "ui"
import Quickshell
import Quickshell.Wayland

// The session lock (ext-session-lock via WlSessionLock). Always instantiated, never behind
// a loader: destroying it while locked would leave the session locked with no client.
// `locked` follows the lock contract's wantLocked, or stays true while an unlock is held;
// this file never decides to unlock.
Scope {
    id: root
    required property var contract   // lock
    required property var clock      // clock contract
    required property var transitions
    property int holdMaxMs: 0
    property bool allowEmpty: false
    property string focusName: ""

    readonly property bool want: contract.detail.wantLocked
    property string lockedPrimaryName: ""
    readonly property var primaryScreen: {
        const list = Array.from(Quickshell.screens);
        const name = root.lockWanted && root.lockedPrimaryName !== "" ? root.lockedPrimaryName : root.focusName;
        return (name !== "" ? list.find(s => s.name === name) : null) ?? list[0] ?? null;
    }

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
        readonly property int maxMs: root.holdMaxMs
        function hold() { if (!root.want) return; root.viewWantsHold = true; }
        function release() { root.releaseUnlock(); }
    }

    property bool viewWantsHold: false
    property bool armed: false
    readonly property bool armedHold: armed && holdMaxMs > 0 && viewWantsHold
    readonly property bool held: armedHold && !want
    readonly property bool lockWanted: want || armedHold
    property int surfacesBuilt: 0

    onLockWantedChanged: {
        if (lockWanted) {
            const list = Array.from(Quickshell.screens);
            const chosen = (root.focusName !== "" ? list.find(s => s.name === root.focusName) : null) ?? list[0] ?? null;
            lockedPrimaryName = chosen ? chosen.name : "";
            return;
        }
        lockedPrimaryName = "";
        viewWantsHold = false;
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
        locked: root.lockWanted
        onSecureChanged: {
            root.report();
            if (secure) { root.transitions.lockUp(); holdHandle.lockShown(); }
        }
        onLockStateChanged: if (!locked && root.want) root.contract.invoke("secured", { ok: false })

        WlSessionLockSurface {
            FrameProbe { name: "lock" }
            id: surf
            color: "black"
            Component.onCompleted: root.surfacesBuilt++
            readonly property bool primary: !!screen && screen === root.primaryScreen
            QtObject {
                id: fieldUi
                readonly property bool empty: field.empty
                readonly property bool fieldFocused: field.activeFocus
            }
            Lock {
                id: lockView
                anchors.fill: parent
                contract: viewContract
                clock: viewClock
                primary: surf.primary
                hold: holdHandle
                ui: fieldUi
            }
            SecretField {
                id: field
                slot: surf.primary ? lockView.secretSlot : null
                style: lockView.secretStyle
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

    Connections {
        target: root.contract
        function onStateChanged() { if (root.contract.state === "locking") Qt.callLater(root.report); }
    }
    Component.onCompleted: { armed = want; Qt.callLater(report); }

    function snapshot() {
        return { view: "Lock.qml", holdMaxMs, viewHolds: viewWantsHold, armed, held, locked: lock.locked, lastHoldMs, releasedBy, surfacesBuilt };
    }
}
