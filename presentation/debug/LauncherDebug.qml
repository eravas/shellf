pragma ComponentBehavior: Bound

import QtQuick

// Debug launcher: plain text rows, everything from the launcher contract. The view only
// (Stage 10d): the host (LauncherWindow.qml) keeps the window, the search field (drawn over
// `querySlot`), the selection and the keys:
//   type: search      Up/Down, Ctrl+P/N, Shift+Tab/Tab: move      PageUp/PageDown: a page
//   Enter: launch the selected entry      Esc: close
// Desktop actions are secondary rows ("↳ action (App)").
Item {
    id: win
    required property var contract   // launcher (view contract: no invoke)
    property var skin: null
    required property var ui
    required property var handle
    readonly property var d: contract.detail
    readonly property var results: d.results ?? []
    readonly property int sel: ui.selected
    readonly property int rows: 12
    readonly property int pageRows: rows
    readonly property int rowH: 24
    readonly property Item querySlot: slot
    readonly property var queryStyle: ({ font: Qt.font({ pixelSize: 15 }), top: true })

    implicitWidth: 560
    implicitHeight: col.implicitHeight + 16

    onSelChanged: list.positionViewAtIndex(sel, ListView.Contain)

    Rectangle {
        anchors.fill: parent
        color: "white"
        border.width: 2
        border.color: "black"
    }

    Item {
        anchors.fill: parent

        Column {
            id: col
            x: 8
            y: 8
            width: win.implicitWidth - 16
            spacing: 4

            Rectangle {
                width: col.width
                height: 30
                border.width: 2
                border.color: "black"
                Item {
                    id: slot
                    anchors.fill: parent
                    anchors.margins: 6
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
                    width: list.width
                    height: win.rowH
                    color: index === win.sel ? "black" : "white"
                    Text {
                        anchors.verticalCenter: parent.verticalCenter
                        x: row.modelData.kind === "action" ? 24 : 4
                        width: parent.width - x - 4
                        elide: Text.ElideRight
                        textFormat: Text.PlainText
                        text: row.modelData.kind === "action" ? `↳ ${row.modelData.name}  (${row.modelData.sub})`
                            : row.modelData.name + (row.modelData.sub ? `  — ${row.modelData.sub}` : "")
                        color: row.index === win.sel ? "white" : "black"
                        font.pixelSize: 13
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
                text: win.d.query ? "no match" : "no applications"
                font.pixelSize: 12
                opacity: 0.6
            }
            Text {   // errors, never hidden
                width: col.width
                visible: text !== ""
                text: [win.d.lastError, win.d.filterError].filter(s => s).join("\n")
                color: "#b00000"
                font.pixelSize: 11
                wrapMode: Text.Wrap
            }
            Text {
                width: col.width
                text: `${win.d.count} apps · Enter launches · Esc closes`
                font.pixelSize: 10
                opacity: 0.6
            }
        }
    }
}
