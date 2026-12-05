pragma ComponentBehavior: Bound

import QtQuick
import "common"
import Quickshell
import Quickshell.Io
import Quickshell.Wayland
import "keybinds.mjs" as KB

// Keybind cheat sheet overlay (SUPER + /). Created only while open (LazyLoader: zero
// surfaces, timers, or style bindings evaluated at rest). Reads the active compositor's
// config file on open so user customizations show automatically, and derives colours,
// fonts, and radii from the active skin's tokens.
Scope {
    id: root
    property bool open: false
    property string compositorKind: "auto"
    property var skinHost: null
    property string scheme: "light"
    property var screen: null

    readonly property string cfgPath: {
        const base = Quickshell.env("XDG_CONFIG_HOME") || `${Quickshell.env("HOME") || ""}/.config`;
        if (compositorKind === "ext-workspace") return `${base}/mango/config.conf`;
        if (compositorKind === "hyprland") return `${base}/hypr/hyprland.lua`;
        return "";
    }

    Component {
        id: cfgReader
        FileView { blockLoading: true; printErrors: false }
    }

    function readUserConfig() {
        if (!open || cfgPath === "") return "";
        const fv = cfgReader.createObject(root, { path: cfgPath }) as FileView;
        const t = fv.text();
        fv.destroy();
        return t;
    }

    function snapshot() {
        return { open, compositor: compositorKind };
    }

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

            readonly property var sd: root.skinHost && root.skinHost.ok ? root.skinHost.skinData : null
            readonly property var bt: sd && sd.tokens && sd.tokens.color ? sd.tokens : null
            readonly property var pt: sd && sd.tokens && sd.tokens.colors ? sd.tokens : null

            readonly property color bg: (bt ? bt.color.panel : pt ? pt.colors.popover : null) ?? "white"
            readonly property color borderCol: (bt ? bt.color.plateBorder : pt ? pt.colors.popoverBorder : null) ?? "black"
            readonly property color headerBg: (bt ? bt.color.strip : pt ? pt.colors.bar : null) ?? "black"
            readonly property color headerInk: (bt ? bt.color.stripInk : pt ? pt.colors.fg : null) ?? "white"
            readonly property color accent: (bt ? bt.color.stripIdx : pt ? pt.colors.notice : null) ?? "black"
            readonly property color ink: (bt ? bt.color.panelInk : pt ? pt.colors.fg : null) ?? "black"
            readonly property color subInk: (bt ? bt.color.panelSub : pt ? pt.colors.dim : null) ?? "gray"
            readonly property color keyBg: (bt ? bt.color.panelItem : pt ? pt.colors.button : null) ?? "lightgray"
            readonly property color divider: (bt ? bt.color.panelItemBorder : pt ? pt.colors.popoverBorder : null) ?? "gray"
            readonly property real radius: (bt ? bt.radius.plate : pt && pt.radii ? pt.radii.popover : null) ?? 0
            readonly property real smallRadius: (bt ? bt.radius.small : pt && pt.radii ? pt.radii.button : null) ?? 0
            readonly property string monoFont: (bt && bt.type && bt.type.family ? bt.type.family.mono : null) ?? "monospace"
            readonly property string uiFont: (bt && bt.type && bt.type.family ? bt.type.family.ui : null) ?? "sans-serif"

            readonly property var sections: KB.sectionsFor(root.compositorKind, root.readUserConfig())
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
                radius: win.radius
                color: win.bg
                border.width: 2
                border.color: win.borderCol
                clip: true

                Rectangle {
                    id: headerBar
                    anchors { left: parent.left; right: parent.right; top: parent.top; margins: 2 }
                    height: 36
                    color: win.headerBg
                    Row {
                        anchors { left: parent.left; leftMargin: 14; verticalCenter: parent.verticalCenter }
                        spacing: 10
                        Text {
                            text: "KEYBINDS"
                            color: win.accent
                            font.family: win.monoFont
                            font.pixelSize: 13
                            font.weight: Font.Bold
                        }
                        Text {
                            text: root.compositorKind === "ext-workspace" ? "MANGOWC" : root.compositorKind === "hyprland" ? "HYPRLAND" : "SHELLF"
                            color: win.headerInk
                            font.family: win.monoFont
                            font.pixelSize: 12
                        }
                    }
                    Text {
                        anchors { right: parent.right; rightMargin: 14; verticalCenter: parent.verticalCenter }
                        text: "ESC / CLICK OUTSIDE TO CLOSE"
                        color: win.subInk
                        font.family: win.monoFont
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
                            model: win.sections
                            Column {
                                id: sec
                                required property var modelData
                                width: bindGrid.colW
                                spacing: 6

                                Text {
                                    text: sec.modelData.title.toUpperCase()
                                    color: win.accent
                                    font.family: win.monoFont
                                    font.pixelSize: 11
                                    font.weight: Font.Bold
                                }
                                Rectangle { width: parent.width; height: 1; color: win.divider }
                                Repeater {
                                    model: sec.modelData.items
                                    Row {
                                        id: row
                                        required property var modelData
                                        width: sec.width
                                        spacing: 8
                                        Rectangle {
                                            width: 154
                                            height: 22
                                            radius: win.smallRadius
                                            color: win.keyBg
                                            border.width: 1
                                            border.color: win.divider
                                            Text {
                                                anchors { left: parent.left; leftMargin: 6; right: parent.right; rightMargin: 4; verticalCenter: parent.verticalCenter }
                                                elide: Text.ElideRight
                                                text: row.modelData[0]
                                                color: win.ink
                                                font.family: win.monoFont
                                                font.pixelSize: 10
                                                font.weight: Font.DemiBold
                                            }
                                        }
                                        Text {
                                            anchors.verticalCenter: parent.verticalCenter
                                            width: row.width - 162
                                            elide: Text.ElideRight
                                            text: row.modelData[1]
                                            color: win.ink
                                            font.family: win.uiFont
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
