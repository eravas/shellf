pragma ComponentBehavior: Bound

import QtQuick
import "common"
import Quickshell
import Quickshell.Wayland
import "debug"
import "plain"
import "modes.mjs" as M

// The launcher, on `screen`, while its contract is open; nothing exists otherwise (no
// surface, no timers at rest). Mode from presentation config for "launcher".
// An outside click closes it, as with popovers: a transparent surface on layer Top covers
// the screen under the launcher (Overlay) and takes the press, so the window underneath
// never sees it. Notification popups and the polkit dialog are Overlay too, so they stay
// clickable.
Scope {
    id: root
    required property var contract   // launcher
    required property var modes      // config.presentation
    required property var skin
    property var screen: null

    readonly property bool open: contract.state === "open"
    readonly property string mode: M.modeFor(modes, "launcher", skin.ok)

    LazyLoader {
        active: root.open
        PanelWindow {
            FrameProbe { name: "launcher-dismiss" }   // frames rendered, for the idle test (FrameMeter)
            screen: root.screen
            anchors {
                left: true
                right: true
                top: true
                bottom: true
            }
            exclusionMode: ExclusionMode.Ignore
            color: "transparent"
            WlrLayershell.namespace: "shellf-dismiss"
            WlrLayershell.layer: WlrLayer.Top
            WlrLayershell.keyboardFocus: WlrKeyboardFocus.None
            MouseArea {
                anchors.fill: parent
                acceptedButtons: Qt.AllButtons
                onPressed: root.contract.invoke("close", {})
            }
        }
    }
    LazyLoader {
        active: root.open && root.mode === "debug"
        LauncherDebug {
            contract: root.contract
            screen: root.screen
        }
    }
    LazyLoader {
        active: root.open && root.mode === "skin"
        LauncherPlain {
            contract: root.contract
            skin: root.skin
            screen: root.screen
        }
    }
}
