pragma ComponentBehavior: Bound

import QtQuick
import Quickshell
import "debug"
import "plain"
import "modes.mjs" as M

// The polkit dialog, on `screen`, while a request is open; nothing exists otherwise.
// Its mode follows presentation config for "polkit" (debug if the skin is unusable).
Scope {
    id: root
    required property var contract   // polkit
    required property var modes      // config.presentation
    required property var skin
    property var screen: null

    readonly property bool open: ["waiting", "prompt", "retry", "checking"].includes(contract.state)
    readonly property string mode: M.modeFor(modes, "polkit", skin.ok)

    LazyLoader {
        active: root.open && root.mode === "debug"
        PolkitDebug {
            contract: root.contract
            screen: root.screen
        }
    }
    LazyLoader {
        active: root.open && root.mode === "plain"
        PolkitPlain {
            contract: root.contract
            skin: root.skin
            screen: root.screen
        }
    }
}
