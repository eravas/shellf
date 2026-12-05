pragma ComponentBehavior: Bound

import QtQuick
import "common"
import Quickshell
import Quickshell.Wayland
import "keybinds.mjs" as KB

// Keybind cheat sheet overlay (SUPER + /). Created only while open (LazyLoader: zero
// surfaces or timers at rest). Esc, q, /, or clicking outside closes it.
Scope {
    id: root
    property bool open: false
    property string compositorKind: "auto"
    property string scheme: "light"
    property var screen: null

    readonly property bool dark: scheme === "dark"
    readonly property color bg: dark ? "#1E1B19" : "#F3F3F0"
    readonly property color borderCol: dark ? "#3E3934" : "#191715"
    readonly property color headerBg: dark ? "#2A2622" : "#191715"
    readonly property color headerInk: "#F3F3F0"
    readonly property color accent: "#FF5A1F"
    readonly property color ink: dark ? "#F3F3F0" : "#191715"
    readonly property color subInk: dark ? "#9E9890" : "#65605B"
    readonly property color keyBg: dark ? "#25221F" : "#EAEAE7"
    readonly property color divider: dark ? "#332F2B" : "#C6C5C0"

    DismissSurface {
        active: root.open
        screen: root.screen
        probeName: "cheatsheet-dismiss"
        onDismissed: root.open = false
    }

    LazyLoader {
        active: root.open
        PanelWindow {
            id: win
            FrameProbe { name: "cheatsheet" }
            screen: root.screen
            readonly property int maxH: screen && screen.height > 0 ? screen.height - 64 : 700
            implicitWidth: 740
            implicitHeight: Math.min(36 + bindGrid.implicitHeight + 4, maxH)
            exclusionMode: ExclusionMode.Ignore
            color: "transparent"
            WlrLayershell.namespace: "shellf-cheatsheet"
            WlrLayershell.layer: WlrLayer.Overlay
            WlrLayershell.keyboardFocus: WlrKeyboardFocus.Exclusive

            FocusScope {
                id: keyScope
                anchors.fill: parent
                focus: true
                Component.onCompleted: forceActiveFocus()
                Keys.onPressed: (e) => {
                    if (e.key === Qt.Key_Escape || e.key === Qt.Key_Q || e.key === Qt.Key_Slash || e.key === Qt.Key_Question) {
                        root.open = false;
                        e.accepted = true;
                    }
                }
            }

            Rectangle {
                anchors.fill: parent
                color: root.bg
                border.width: 2
                border.color: root.borderCol
                clip: true

                Rectangle {
                    id: headerBar
                    anchors { left: parent.left; right: parent.right; top: parent.top; margins: 2 }
                    height: 36
                    color: root.headerBg
                    Row {
                        anchors { left: parent.left; leftMargin: 14; verticalCenter: parent.verticalCenter }
                        spacing: 10
                        Text {
                            text: "KEYBINDS"
                            color: root.accent
                            font.family: "IBM Plex Mono"
                            font.pixelSize: 13
                            font.weight: Font.Bold
                        }
                        Text {
                            text: root.compositorKind === "ext-workspace" ? "MANGOWC" : root.compositorKind === "hyprland" ? "HYPRLAND" : "SHELLF"
                            color: root.headerInk
                            font.family: "IBM Plex Mono"
                            font.pixelSize: 12
                        }
                    }
                    Text {
                        anchors { right: parent.right; rightMargin: 14; verticalCenter: parent.verticalCenter }
                        text: "ESC / CLICK OUTSIDE TO CLOSE"
                        color: root.subInk
                        font.family: "IBM Plex Mono"
                        font.pixelSize: 10
                    }
                }

                Flickable {
                    anchors { left: parent.left; right: parent.right; top: headerBar.bottom; bottom: parent.bottom; margins: 2 }
                    contentWidth: width
                    contentHeight: bindGrid.implicitHeight
                    clip: true
                    boundsBehavior: Flickable.StopAtBounds

                    Grid {
                        id: bindGrid
                        width: parent.width
                        padding: 14
                        columns: 2
                        columnSpacing: 20
                        rowSpacing: 16
                        readonly property real colW: Math.floor((width - 28 - columnSpacing) / 2)

                        Repeater {
                            model: KB.sectionsFor(root.compositorKind)
                            Column {
                                id: sec
                                required property var modelData
                                width: bindGrid.colW
                                spacing: 6

                                Text {
                                    text: sec.modelData.title.toUpperCase()
                                    color: root.accent
                                    font.family: "IBM Plex Mono"
                                    font.pixelSize: 11
                                    font.weight: Font.Bold
                                }
                                Rectangle { width: parent.width; height: 1; color: root.divider }
                                Repeater {
                                    model: sec.modelData.items
                                    Row {
                                        id: row
                                        required property var modelData
                                        width: sec.width
                                        spacing: 8
                                        Rectangle {
                                            width: 148
                                            height: 22
                                            color: root.keyBg
                                            border.width: 1
                                            border.color: root.divider
                                            Text {
                                                anchors { left: parent.left; leftMargin: 6; verticalCenter: parent.verticalCenter }
                                                text: row.modelData[0]
                                                color: root.ink
                                                font.family: "IBM Plex Mono"
                                                font.pixelSize: 10
                                                font.weight: Font.DemiBold
                                            }
                                        }
                                        Text {
                                            anchors.verticalCenter: parent.verticalCenter
                                            width: row.width - 156
                                            elide: Text.ElideRight
                                            text: row.modelData[1]
                                            color: root.ink
                                            font.family: "IBM Plex Sans Condensed"
                                            font.pixelSize: 12
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
