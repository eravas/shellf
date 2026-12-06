pragma ComponentBehavior: Bound

import QtQuick
import Quickshell
import "skin.mjs" as S

// Plain launcher: the view only (Stage 10d). The host (LauncherWindow.qml) keeps the window,
// the query field (drawn over `querySlot`), the selection and the keys; this draws the rows
// from the skin's tokens: desktop actions are indented secondary rows; app icons come from
// the icon theme (or an absolute path in Icon=); a missing icon leaves the space empty.
// API: LauncherWindow.qml.
Item {
    id: win
    required property var contract   // launcher (view contract: no invoke)
    required property var skin
    required property var ui
    required property var handle
    readonly property var t: (skin && skin.tokens) || S.EMPTY_TOKENS
    readonly property var d: contract.detail
    readonly property var results: d.results ?? []
    readonly property int sel: ui.selected
    readonly property int rows: t.popover.launcherRows
    readonly property int pageRows: rows
    readonly property int rowH: t.popover.rowHeight
    readonly property Item querySlot: slot
    readonly property var queryStyle: ({ color: t.colors.fg, selectionColor: t.colors.focus, font: Qt.font({ pixelSize: t.type.popoverTitle }) })

    implicitWidth: t.popover.launcherWidth
    implicitHeight: col.implicitHeight + 2 * t.spacing.popoverPadding

    onSelChanged: list.positionViewAtIndex(sel, ListView.Contain)
    function iconFor(name) {
        if (!name) return "";
        if (name.startsWith("/")) return `file://${name.replace(/%/g, "%25").replace(/#/g, "%23").replace(/\?/g, "%3F")}`;
        return Quickshell.iconPath(name, true);   // "" if the theme has no such icon
    }

    Rectangle {
        anchors.fill: parent
        color: win.t.colors.popover
        radius: win.t.radii.popover
        border.width: 1
        border.color: win.t.colors.popoverBorder
    }

    Item {
        anchors.fill: parent

        Column {
            id: col
            x: win.t.spacing.popoverPadding
            y: win.t.spacing.popoverPadding
            width: win.implicitWidth - 2 * win.t.spacing.popoverPadding
            spacing: win.t.spacing.popoverGap

            Rectangle {
                width: col.width
                height: win.t.popover.buttonHeight + 8
                radius: win.t.radii.button
                color: win.t.colors.field
                border.width: 1
                border.color: win.t.colors.focus
                Item {
                    id: slot
                    anchors.fill: parent
                    anchors.leftMargin: win.t.spacing.buttonPadX
                    anchors.rightMargin: win.t.spacing.buttonPadX
                    Text {
                        anchors.verticalCenter: parent.verticalCenter
                        visible: win.ui.empty
                        text: "Search applications"
                        color: win.t.colors.dim
                        font.pixelSize: win.t.type.popoverTitle
                    }
                }
            }
            ListView {
                id: list
                width: col.width
                height: Math.min(win.results.length, win.rows) * win.rowH
                clip: true
                boundsBehavior: Flickable.StopAtBounds
                model: win.results
                currentIndex: win.sel
                delegate: Rectangle {
                    id: row
                    required property var modelData
                    required property int index
                    readonly property bool action: modelData.kind === "action"
                    readonly property string iconSrc: win.iconFor(modelData.icon)
                    width: list.width
                    height: win.rowH
                    radius: win.t.radii.button
                    color: index === win.sel ? win.t.colors.button : "transparent"
                    border.width: index === win.sel ? 1 : 0
                    border.color: win.t.colors.focus
                    Row {
                        anchors.verticalCenter: parent.verticalCenter
                        x: (row.action ? win.t.popover.rowIcon + win.t.spacing.popoverGap : 0) + win.t.spacing.buttonGap
                        spacing: win.t.spacing.popoverGap
                        Item {
                            width: row.action ? win.t.popover.rowIcon * 0.75 : win.t.popover.rowIcon
                            height: width
                            anchors.verticalCenter: parent.verticalCenter
                            Image {
                                anchors.fill: parent
                                visible: row.iconSrc !== ""
                                source: row.iconSrc
                                sourceSize: Qt.size(win.t.popover.rowIcon, win.t.popover.rowIcon)
                                asynchronous: true
                                fillMode: Image.PreserveAspectFit
                            }
                        }
                        Column {
                            anchors.verticalCenter: parent.verticalCenter
                            width: Math.max(0, list.width - parent.x - x - win.t.spacing.buttonGap)
                            Text {
                                width: parent.width
                                elide: Text.ElideRight
                                textFormat: Text.PlainText
                                text: row.modelData.name
                                color: win.t.colors.fg
                                font.pixelSize: row.action ? win.t.type.popoverBody : win.t.type.label
                            }
                            Text {
                                width: parent.width
                                visible: text !== ""
                                elide: Text.ElideRight
                                textFormat: Text.PlainText
                                text: row.modelData.sub
                                color: win.t.colors.dim
                                font.pixelSize: win.t.type.popoverDim
                            }
                        }
                    }
                    MouseArea {
                        anchors.fill: parent
                        onClicked: win.handle.launch(row.index)
                    }
                }
            }
            Text {
                width: col.width
                visible: win.results.length === 0
                text: win.d.query ? "No match" : "No applications"
                color: win.t.colors.dim
                font.pixelSize: win.t.type.popoverBody
            }
            Text {   // errors, never hidden
                width: col.width
                visible: text !== ""
                text: [win.d.lastError, win.d.filterError].filter(s => s).join("\n")
                color: win.t.colors.critical
                font.pixelSize: win.t.type.popoverDim
                wrapMode: Text.Wrap
                textFormat: Text.PlainText
            }
        }
    }
}
