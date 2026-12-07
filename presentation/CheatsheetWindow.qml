pragma ComponentBehavior: Bound

import QtQuick
import "common"
import "ui"
import Quickshell
import Quickshell.Io
import Quickshell.Wayland
import "keybinds.mjs" as KB

// Keybind cheat sheet overlay (SUPER + /). Created only while open (LazyLoader: zero
// surfaces, timers, or style bindings evaluated at rest). Reads the active compositor's
// config file on open and styles from presentation/ui Tokens.
Scope {
    id: root
    property bool open: false
    property string compositorKind: "auto"
    property var screen: null
    property string cfgText: ""

    readonly property string cfgPath: {
        const base = Quickshell.env("XDG_CONFIG_HOME") || `${Quickshell.env("HOME") || ""}/.config`;
        if (compositorKind === "ext-workspace") return `${base}/mango/config.conf`;
        if (compositorKind === "hyprland") return `${base}/hypr/hyprland.lua`;
        return "";
    }

    FileView {
        id: cfgFile
        path: root.open ? root.cfgPath : ""
        blockLoading: false
        printErrors: false
        onLoaded: root.cfgText = text()
        onLoadFailed: root.cfgText = ""
    }
    onOpenChanged: if (!open) cfgText = ""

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

            readonly property var tk: Tokens.ok ? Tokens.t : null
            readonly property var c: tk ? tk.color : null

            readonly property color bg: c ? c.panel : "white"
            readonly property color borderCol: c ? c.fillBorder : "black"
            readonly property color headerBg: c ? c.invertedFill : "black"
            readonly property color headerInk: c ? c.invertedInk : "white"
            readonly property color accent: c ? c.accent : "black"
            readonly property color ink: c ? c.panelInk : "black"
            readonly property color subInk: c ? c.panelSub : "gray"
            readonly property color keyBg: c ? c.panelItem : "lightgray"
            readonly property color divider: c ? c.panelItemBorder : "gray"
            readonly property real radius: tk ? tk.radius.plate : 0
            readonly property real smallRadius: tk ? tk.radius.small : 0
            readonly property string monoFont: tk && tk.type && tk.type.family ? tk.type.family.mono : "monospace"
            readonly property string uiFont: tk && tk.type && tk.type.family ? tk.type.family.ui : "sans-serif"

            readonly property var sections: KB.sectionsFor(root.compositorKind, root.cfgText).concat([KB.BAR_KEYBOARD_SECTION])
            readonly property int maxW: screen && screen.width > 0 ? Math.min(740, screen.width - 48) : 740
            readonly property int maxH: screen && screen.height > 0 ? screen.height - 64 : 700
            implicitWidth: maxW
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
                function scrollBy(dy) {
                    const maxY = Math.max(0, flick.contentHeight - flick.height);
                    flick.contentY = Math.max(0, Math.min(maxY, flick.contentY + dy));
                }
                Keys.onPressed: (e) => {
                    if (e.key === Qt.Key_Escape || e.key === Qt.Key_Q || e.key === Qt.Key_Slash || e.key === Qt.Key_Question) {
                        root.open = false;
                        e.accepted = true;
                    } else if (e.key === Qt.Key_Up) { scrollBy(-40); e.accepted = true; }
                    else if (e.key === Qt.Key_Down) { scrollBy(40); e.accepted = true; }
                    else if (e.key === Qt.Key_PageUp) { scrollBy(-Math.max(80, flick.height * 0.8)); e.accepted = true; }
                    else if (e.key === Qt.Key_PageDown) { scrollBy(Math.max(80, flick.height * 0.8)); e.accepted = true; }
                    else if (e.key === Qt.Key_Home) { flick.contentY = 0; e.accepted = true; }
                    else if (e.key === Qt.Key_End) { flick.contentY = Math.max(0, flick.contentHeight - flick.height); e.accepted = true; }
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
                            readonly property string desktop: (Quickshell.env("XDG_CURRENT_DESKTOP") || "").toUpperCase()
                            text: root.compositorKind === "hyprland" ? "HYPRLAND" : root.compositorKind === "ext-workspace" ? (root.cfgText !== "" ? "MANGOWC" : desktop || "WAYLAND") : "SHELLF"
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
                    id: flick
                    anchors { left: parent.left; right: parent.right; top: headerBar.bottom; bottom: parent.bottom; margins: 2 }
                    contentWidth: width
                    contentHeight: bindGrid.implicitHeight
                    clip: true
                    boundsBehavior: Flickable.StopAtBounds

                    Grid {
                        id: bindGrid
                        width: parent.width
                        padding: 14
                        columns: win.width >= 600 ? 2 : 1
                        columnSpacing: 20
                        rowSpacing: 16
                        readonly property real colW: columns === 1 ? width - 28 : Math.floor((width - 28 - columnSpacing) / 2)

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
                                            id: keyBadge
                                            width: Math.min(180, Math.floor(row.width * 0.48))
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
                                            width: row.width - keyBadge.width - row.spacing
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
