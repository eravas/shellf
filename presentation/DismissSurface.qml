import QtQuick
import "common"
import Quickshell
import Quickshell.Wayland

// Transparent full-screen layer-Top catcher mapped under an Overlay surface (popover,
// launcher, cheat sheet). A press anywhere outside the overlay closes it and is consumed
// so windows underneath never receive the stray click. Created only while `active`.
Scope {
    id: root
    property bool active: false
    property var screen: null
    property string probeName: "dismiss"
    signal dismissed()

    Variants {
        model: root.active ? (Quickshell.screens.length > 0 ? Quickshell.screens : (root.screen ? [root.screen] : [])) : []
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
            }
        }
    }
}
