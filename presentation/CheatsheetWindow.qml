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
    property string compositor: "auto"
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

    LazyLoader {
        active: root.open
        PanelWindow {
            FrameProbe { name: "cheatsheet-dismiss" }
            screen: root.screen
            anchors { left: true; right: true; top: true; bottom: true }
            exclusionMode: ExclusionMode.Ignore
            color: "transparent"
            WlrLayershell.namespace: "shellf-dismiss"
            WlrLayershell.layer: WlrLayer.Top
            WlrLayershell.keyboardFocus: WlrKeyboardFocus.None
            MouseArea {
                anchors.fill: parent
                acceptedButtons: Qt.AllButtons
                onPressed: root.open = false
            }
        }
    }

    LazyLoader {
        active: root.open
        PanelWindow {
            id: win
            FrameProbe { name: "cheatsheet" }
            screen: root.screen
            implicitWidth: 740
            implicitHeight: Math.min(content.implicitHeight + 2, screen ? screen.height - 64 : 700)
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

                Column {
                    id: content
                    anchors { left: parent.left; right: parent.right; top: parent.top }

                    Rectangle {
                        width: parent.width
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
                                text: root.compositor === "ext-workspace" ? "MANGOWC" : root.compositor === "hyprland" ? "HYPRLAND" : "SHELLF"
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

                    Grid {
                        width: parent.width
                        padding: 14
                        columns: 2
                        columnSpacing: 20
                        rowSpacing: 16
                        readonly property real colW: Math.floor((width - 28 - columnSpacing) / 2)

                        Repeater {
                            model: KB.sectionsFor(root.compositor)
                            Column {
                                id: sec
                                required property var modelData
                                width: parent.colW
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
