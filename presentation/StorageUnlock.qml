pragma ComponentBehavior: Bound

import QtQuick
import Quickshell
import "debug"
import "plain"
import "modes.mjs" as M

// The LUKS passphrase dialog, on `screen`, while the storage contract has an unlock prompt
// open; nothing exists otherwise. Mode from presentation config for "storage".
Scope {
    id: root
    required property var contract   // storage
    required property var modes
    required property var skin
    property var screen: null

    readonly property bool open: !!contract.detail.unlock
    readonly property string mode: M.modeFor(modes, "storage", skin.ok)

    LazyLoader {
        active: root.open && root.mode === "debug"
        StorageUnlockDebug {
            contract: root.contract
            screen: root.screen
        }
    }
    LazyLoader {
        active: root.open && root.mode === "plain"
        StorageUnlockPlain {
            contract: root.contract
            skin: root.skin
            screen: root.screen
        }
    }
}
