pragma ComponentBehavior: Bound

import QtQuick
import Quickshell
import Quickshell.Wayland
import "debug"
import "plain"
import "modes.mjs" as M

// The session lock (ext-session-lock via WlSessionLock). Always instantiated, never behind
// a loader: destroying it while locked would leave the session locked with no client
// (Quickshell does that on purpose; the compositor then shows its lockdead screen).
// `locked` follows the lock contract's wantLocked; this file never decides to unlock. It
// reports the compositor's answer back (`secured`): granted, or the lock ended without the
// contract asking (denied, or taken away), so the model can fall back to swaylock.
// One surface per screen: the time on each, the password field on `focusName`'s screen (or
// the first). Reads only the lock and clock contracts, nothing else.
Scope {
    id: root
    required property var contract   // lock
    required property var clock      // clock contract
    required property var modes
    required property var skin
    property string focusName: ""

    readonly property bool want: contract.detail.wantLocked
    readonly property string mode: M.modeFor(modes, "lock", skin.ok)

    function report() {
        if (!want) return;
        if (lock.secure) contract.invoke("secured", { ok: true });
    }

    WlSessionLock {
        id: lock
        locked: root.want
        onSecureChanged: root.report()
        // Ended without the contract asking: denied while locking, or taken away later.
        onLockStateChanged: if (!locked && root.want) root.contract.invoke("secured", { ok: false })

        WlSessionLockSurface {
            id: surf
            color: "black"
            readonly property bool primary: root.focusName === "" ? Quickshell.screens[0] === screen : !!screen && screen.name === root.focusName
            Loader {
                anchors.fill: parent
                active: root.mode === "debug"
                sourceComponent: LockDebug {
                    contract: root.contract
                    clock: root.clock
                    primary: surf.primary
                }
            }
            Loader {
                anchors.fill: parent
                active: root.mode === "plain"
                sourceComponent: LockPlain {
                    contract: root.contract
                    clock: root.clock
                    skin: root.skin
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
    Component.onCompleted: Qt.callLater(report)
}
