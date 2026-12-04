pragma ComponentBehavior: Bound

import QtQuick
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
// away), so the model can fall back to swaylock.
// One surface per screen: the time on each, the password field on `focusName`'s screen (or
// the first). The view is the lock skin's (SkinHost.lockSkin: the active skin if it provides
// lock, else plain), loaded by URL, or LockDebug. Reads only the lock and clock contracts.
//
// Unlock hold (lock.transitionMaxMs, Stage 10b): when PAM has said yes, a view that declares
// `holdsUnlock: true` may keep the screen locked to play a transition, until it calls
// `host.releaseUnlock()` or `holdMaxMs` passes (a single-shot timer here, whatever the view
// does), whichever is first. The presentation may delay an unlock, never cause one:
// `locked` is `want || held`, and `held` can only add to it. `armed` is set when a lock
// begins, so `held` is already true at the moment `want` turns false (no frame unlocked in
// between), and cleared when the hold ends. A new lock request during the hold just keeps
// `want` true; the hold is dropped.
Scope {
    id: root
    required property var contract   // lock
    required property var clock      // clock contract
    required property var modes
    required property var skinHost
    required property var transitions
    property int holdMaxMs: 0        // lock.transitionMaxMs, already clamped to 0–3000
    property string focusName: ""

    readonly property bool want: contract.detail.wantLocked
    readonly property var lockSkin: skinHost.lockSkin
    readonly property string mode: lockSkin ? M.modeFor(modes, "lock", lockSkin.data ? lockSkin.data.ok !== false : true) : "debug"
    readonly property string viewUrl: mode === "skin" && lockSkin ? lockSkin.url : ""
    readonly property var options: lockSkin ? lockSkin.options : ({})   // the lock skin's manifest options

    readonly property bool lockWanted: want || armedHold
    property var primaryView: null
    readonly property bool viewHolds: !!(primaryView && primaryView.holdsUnlock === true)
    property bool armed: false
    // `locked` reads `want` along one path only. armedHold doesn't depend on `want`, so when
    // `want` turns false it is still true (armed is only cleared in handlers, afterwards).
    // A second path through `want` (an earlier version: held = armed && !want && …) let
    // `locked` be evaluated false for one step before `held` caught up: Quickshell unlocked
    // and locked again (new surfaces). surfacesBuilt in the dump guards against that.
    readonly property bool armedHold: armed && holdMaxMs > 0 && viewHolds
    readonly property bool held: armedHold && !want       // for the dump: an unlock is being held now
    property int surfacesBuilt: 0
    property double heldSince: 0
    // The last unlock, for the dump: ms from PAM's yes to the end of the hold (0 when not
    // held: `locked` follows want at once), and what ended it ("view", "deadline", "none").
    property int lastHoldMs: -1
    property string releasedBy: ""

    // For the view: the only thing it can do about the lock is let a held unlock go.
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
        heldSince = Date.now();
        transitions.unlockAsked();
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
        onSecureChanged: { root.report(); if (secure) root.transitions.lockUp(); }
        // Ended without the contract asking: denied while locking, or taken away later.
        onLockStateChanged: if (!locked && root.want) root.contract.invoke("secured", { ok: false })

        WlSessionLockSurface {
            id: surf
            color: "black"
            Component.onCompleted: root.surfacesBuilt++
            readonly property bool primary: root.focusName === "" ? Quickshell.screens[0] === screen : !!screen && screen.name === root.focusName
            Loader {
                anchors.fill: parent
                active: root.viewUrl === ""
                sourceComponent: LockDebug {
                    contract: root.contract
                    clock: root.clock
                    primary: surf.primary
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
                    setSource(url, { contract: root.contract, clock: root.clock, skin: root.lockSkin.data, primary: surf.primary, host: root });
                }
                Binding { target: skinView.item; property: "primary"; value: surf.primary; when: skinView.status === Loader.Ready }
                onStatusChanged: if (status === Loader.Error) console.warn(`shellf lock: ${url} failed to load; using the debug view`)
                readonly property bool isPrimaryView: status === Loader.Ready && surf.primary
                onIsPrimaryViewChanged: if (isPrimaryView) root.primaryView = item
            }
            // A skin view that fails to load leaves the debug view, so the field is never missing.
            Loader {
                anchors.fill: parent
                active: skinView.status === Loader.Error
                sourceComponent: LockDebug {
                    contract: root.contract
                    clock: root.clock
                    primary: surf.primary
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
            holdMaxMs, viewHolds, armed, held, locked: lock.locked, lastHoldMs, releasedBy, surfacesBuilt };
    }
}
