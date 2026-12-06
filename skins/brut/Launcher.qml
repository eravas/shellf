pragma ComponentBehavior: Bound

import QtQuick
import Quickshell

// brut's launcher (Stage 10e milestone 5): the view only. The host (LauncherWindow.qml) keeps
// the window, the keys (typing filters, Up/Down and Page Up/Down move, Enter launches, Esc
// closes) and the query field, drawn over `querySlot`. A plate with its strip (07 RUN), the
// query field, the results (the selected one on cobalt), "no match", and errors, stated.
Item {
    id: win
    required property var contract   // launcher (view contract: no invoke)
    required property var skin
    required property var ui
    required property var handle
    readonly property var tk: Tokens.ok ? Tokens.t : null
    readonly property var sp: tk ? tk.space.launcher : null
    readonly property var c: tk ? tk.color : null
    readonly property var d: contract.detail ?? ({})
    readonly property var results: d.results ?? []
    readonly property int sel: ui.selected
    readonly property int pageRows: sp ? sp.rows : 1
    readonly property Item querySlot: slot
    readonly property var queryStyle: ({
        color: c ? c.panelInk : "transparent",
        selectionColor: c ? c.notice : "transparent",
        font: Qt.font({ family: Tokens.family("ui"), pixelSize: tk ? tk.type.size.query : 0, weight: tk ? tk.type.weight.medium : 0 }),
    })
    implicitWidth: sp ? sp.width : 0
    implicitHeight: plate.implicitHeight

    onSelChanged: list.positionViewAtIndex(sel, ListView.Contain)
    function iconFor(name) {
        if (!name) return "";
        if (name.startsWith("/")) return "file://" + name.split("/").map(encodeURIComponent).join("/");
        return Quickshell.iconPath(name, true);
    }

    Plate {
        id: plate
        anchors { left: parent.left; right: parent.right }
        code: win.tk ? win.tk.codes.launcher : null
        color: win.c ? win.c.panel : "transparent"
        Column {
            id: col
            width: parent.width
            padding: win.sp ? win.sp.pad : 0
            spacing: win.sp ? win.sp.gap : 0
            readonly property real inner: width - leftPadding - rightPadding
            Rectangle {   // the query field: the host's input is drawn over slot
                width: col.inner
                height: win.sp ? win.sp.queryHeight : 0
                radius: win.tk ? win.tk.radius.small : 0
                color: win.c ? win.c.plateRecess : "transparent"
                border.width: win.tk ? win.tk.space.panel.focusRing : 0
                border.color: win.c ? (win.ui.fieldFocused ? win.c.focus : win.c.panelItemBorder) : "transparent"
                Item {
                    id: slot
                    anchors { fill: parent; leftMargin: win.sp ? win.sp.rowPadX : 0; rightMargin: win.sp ? win.sp.rowPadX : 0 }
                    BText {
                        anchors.verticalCenter: parent.verticalCenter
                        visible: win.ui.empty
                        role: "mono"; size: "code"
                        color: win.c ? win.c.panelSub : "transparent"
                        text: "SEARCH APPLICATIONS"
                    }
                }
            }
            ListView {
                id: list
                width: col.inner
                height: Math.min(win.results.length, win.pageRows) * (win.sp ? win.sp.row : 0)
                clip: true
                boundsBehavior: Flickable.StopAtBounds
                model: win.results
                currentIndex: win.sel
                delegate: Rectangle {
                    id: row
                    required property var modelData
                    required property int index
                    readonly property bool action: modelData.kind === "action"
                    readonly property bool current: index === win.sel
                    readonly property string iconSrc: win.iconFor(modelData.icon)
                    width: list.width
                    height: win.sp ? win.sp.row : 0
                    radius: win.tk ? win.tk.radius.small : 0
                    color: !win.c ? "transparent" : current ? win.c.notice : win.c.transparent
                    Row {
                        anchors.verticalCenter: parent.verticalCenter
                        x: win.sp ? (row.action ? win.sp.rowPadX + win.sp.icon : win.sp.rowPadX) : 0
                        spacing: win.sp ? win.sp.rowPadX : 0
                        Image {
                            anchors.verticalCenter: parent.verticalCenter
                            width: win.sp ? win.sp.icon : 0
                            height: width
                            visible: row.iconSrc !== "" && !row.action
                            source: !row.action ? row.iconSrc : ""
                            sourceSize: Qt.size(width, height)
                            asynchronous: true
                            fillMode: Image.PreserveAspectFit
                        }
                        Column {
                            anchors.verticalCenter: parent.verticalCenter
                            width: list.width - parent.x - (win.sp ? win.sp.rowPadX + (!row.action && row.iconSrc !== "" ? win.sp.icon + win.sp.rowPadX : 0) : 0)
                            BText {
                                width: parent.width
                                elide: Text.ElideRight
                                textFormat: Text.PlainText
                                role: "ui"; size: "launcherName"; weight: row.current ? "bold" : "medium"
                                color: !win.c ? "transparent" : row.current ? win.c.noticeInk : win.c.panelInk
                                text: row.modelData.name
                            }
                            BText {
                                width: parent.width
                                visible: text !== ""
                                elide: Text.ElideRight
                                textFormat: Text.PlainText
                                role: "mono"; size: "launcherSub"
                                color: !win.c ? "transparent" : row.current ? win.c.noticeInk : win.c.panelSub
                                text: row.modelData.sub ?? ""
                            }
                        }
                    }
                    MouseArea {
                        anchors.fill: parent
                        onClicked: win.handle.launch(row.index)
                    }
                }
            }
            BText {
                visible: win.results.length === 0
                role: "mono"; size: "code"
                color: win.c ? win.c.panelSub : "transparent"
                text: win.d.query ? "NO MATCH" : "NO APPLICATIONS"
            }
            BText {   // errors, never hidden
                width: col.inner
                visible: text !== ""
                wrapMode: Text.Wrap
                textFormat: Text.PlainText
                role: "mono"; size: "code"
                color: win.c ? win.c.critical : "transparent"
                text: [win.d.lastError, win.d.filterError].filter(s => s).join("\n")
            }
        }
    }
}
