pragma ComponentBehavior: Bound

import QtQuick
import "ui"
import Quickshell
import Quickshell.Wayland

// Optional one-shot magic flood overlay triggered via `qs ipc call shellf invokeFlash`
// by external Rofi wrapper (invoke.sh). Zero overhead at rest; Rofi remains decoupled.
Scope {
    id: root
    property bool active: false
    property var screen: null
    property int flashWidth: 450
    property int flashHeight: 310

    function trigger() {
        active = false;
        active = true;
    }

    function snapshot() {
        return { active };
    }

    LazyLoader {
        active: root.active
        PanelWindow {
            id: win
            screen: root.screen
            implicitWidth: root.flashWidth
            implicitHeight: root.flashHeight
            exclusionMode: ExclusionMode.Ignore
            color: "transparent"
            WlrLayershell.namespace: "shellf-invoke-flash"
            WlrLayershell.layer: WlrLayer.Overlay
            WlrLayershell.keyboardFocus: WlrKeyboardFocus.None

            readonly property var tk: Tokens.ok ? Tokens.t : null
            readonly property var col: tk ? tk.color : null

            Item {
                anchors.fill: parent

                Rectangle {
                    id: flood
                    anchors.left: parent.left
                    anchors.right: parent.right
                    y: 56
                    height: 40
                    color: win.col ? win.col.magic : "#C074FF"
                    opacity: 0.34
                }

                SequentialAnimation {
                    id: castSeq
                    running: true
                    // 1. Translucent magic flood across the full Invoke frame
                    ParallelAnimation {
                        NumberAnimation { target: flood; property: "y"; to: 0; duration: 180; easing.type: Easing.OutCubic }
                        NumberAnimation { target: flood; property: "height"; to: root.flashHeight; duration: 180; easing.type: Easing.OutCubic }
                        NumberAnimation { target: flood; property: "opacity"; to: 0.38; duration: 180 }
                    }
                    // 2. Micro-beat pause once fully flooded
                    PauseAnimation { duration: 42 }
                    // 3. Snap completely opaque right before dismiss
                    NumberAnimation { target: flood; property: "opacity"; to: 1.0; duration: 18 }
                    PauseAnimation { duration: 60 }
                    // 4. Vanish immediately as invoked action triggers
                    NumberAnimation { target: flood; property: "opacity"; to: 0.0; duration: 60; easing.type: Easing.InQuad }
                    ScriptAction { script: root.active = false }
                }
            }
        }
    }
}
