pragma ComponentBehavior: Bound

import QtQuick
import "common"
import Quickshell
import Quickshell.Wayland

// Transparent full-screen layer-Top catcher mapped under an Overlay surface (popover,
// cheat sheet). A press anywhere outside the overlay closes it and is consumed
// so windows underneath never receive the stray click. Created only while `active`.
Scope {
    id: root
    property bool active: false
    property var screen: null
    property var excludeScreen: null
    property string probeName: "dismiss"
    signal dismissed()

    readonly property var targetScreens: Quickshell.screens.length > 0 ? Quickshell.screens : (root.screen ? [root.screen] : [])

    Variants {
        model: root.active ? root.targetScreens.filter(s => s !== root.excludeScreen) : []
        PanelWindow {
            required property var modelData
            FrameProbe { name: root.probeName }
            screen: modelData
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
                onPressed: root.dismissed()
                onWheel: (w) => { root.dismissed(); w.accepted = true; }
            }
        }
    }
}
