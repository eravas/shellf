pragma ComponentBehavior: Bound

import QtQuick
import Quickshell
import Quickshell.Wayland
import "ui"

// One-shot black curtain at session startup: fades from pure black to transparent
// so the greeter -> black VT -> Wayland session handoff is seamless, then unloads
// itself and signals the bar to slide in its tiles.
Scope {
    id: root
    required property var screen
    required property bool animate

    property bool active: animate
    signal revealed()

    Component.onCompleted: {
        if (!animate) Qt.callLater(() => root.revealed());
    }

    LazyLoader {
        active: root.active
        PanelWindow {
            id: curtainWin
            screen: root.screen
            anchors { left: true; right: true; top: true; bottom: true }
            exclusionMode: ExclusionMode.Ignore
            WlrLayershell.namespace: "shellf-curtain"
            WlrLayershell.layer: WlrLayer.Overlay
            WlrLayershell.keyboardFocus: WlrKeyboardFocus.None
            surfaceFormat.opaque: false
            color: "transparent"

            Rectangle {
                id: veil
                anchors.fill: parent
                color: "#000000"
                opacity: 1
            }

            SequentialAnimation {
                running: true
                PauseAnimation { duration: 80 }
                NumberAnimation {
                    target: veil
                    property: "opacity"
                    from: 1
                    to: 0
                    duration: Tokens.ok ? Tokens.t.motion.expandMs : 260
                    easing.type: Tokens.ok ? Easing.BezierSpline : Easing.OutCubic
                    easing.bezierCurve: Tokens.ok ? Tokens.t.motion.expandCurve.concat([1, 1]) : []
                }
                ScriptAction {
                    script: {
                        root.revealed();
                        root.active = false;
                    }
                }
            }
        }
    }
}
