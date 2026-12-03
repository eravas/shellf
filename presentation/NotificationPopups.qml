pragma ComponentBehavior: Bound

import QtQuick
import Quickshell
import "debug"
import "plain"
import "modes.mjs" as M

// Notification popups on `screen`, at the bar's edge, while there are any; nothing exists
// otherwise. Mode from presentation config for "notifications". While the history popover
// is open (`suppressed`) they are hidden: the history lists them, and both sit at the top.
Scope {
    id: root
    required property var contract   // notifications
    required property var modes
    required property var skin
    required property string edge
    property var screen: null
    property bool suppressed: false

    readonly property bool any: !suppressed && (contract.detail.popups ?? []).length > 0
    readonly property string mode: M.modeFor(modes, "notifications", skin.ok)

    LazyLoader {
        active: root.any && root.mode === "debug"
        NotificationsDebug {
            contract: root.contract
            edge: root.edge
            screen: root.screen
        }
    }
    LazyLoader {
        active: root.any && root.mode === "plain"
        NotificationsPlain {
            contract: root.contract
            edge: root.edge
            skin: root.skin
            screen: root.screen
        }
    }
}
