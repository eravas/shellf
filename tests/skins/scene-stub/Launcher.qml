import QtQuick

// scene-stub's launcher view (Stage 10d): a flat placeholder. The host (LauncherWindow.qml)
// keeps the window, the query field (over querySlot), the selection and every key; this
// lists detail.results, marks ui.selected and calls handle.launch(index) on a click.
Rectangle {
    id: root
    required property var contract   // launcher (view contract)
    property var skin: null
    required property var ui         // selected, empty, fieldFocused
    required property var handle     // launch(index)
    readonly property Item querySlot: slot
    readonly property var queryStyle: ({ color: "#203040", font: Qt.font({ pixelSize: 15 }), padX: 6 })
    readonly property int pageRows: 6
    readonly property var results: contract.detail.results ?? []
    implicitWidth: 420
    implicitHeight: col.implicitHeight + 24
    color: "#203040"

    Column {
        id: col
        x: 12
        y: 12
        width: root.width - 24
        spacing: 6
        Rectangle {
            width: parent.width
            height: 32
            color: "#e8f0ec"
            Item { id: slot; anchors.fill: parent }
            Text { x: 6; anchors.verticalCenter: parent.verticalCenter; visible: root.ui.empty; text: "scene-stub: search"; color: "#8090a0"; font.pixelSize: 14 }
        }
        ListView {
            id: list
            width: parent.width
            height: Math.min(root.results.length, root.pageRows) * 26
            clip: true
            model: root.results
            currentIndex: root.ui.selected
            onCurrentIndexChanged: positionViewAtIndex(currentIndex, ListView.Contain)
            delegate: Rectangle {
                id: row
                required property var modelData
                required property int index
                width: list.width
                height: 26
                color: index === root.ui.selected ? "#e0a040" : "transparent"
                Text {
                    x: row.modelData.kind === "action" ? 24 : 6
                    anchors.verticalCenter: parent.verticalCenter
                    text: row.modelData.name
                    color: "#e8f0ec"
                    font.pixelSize: 13
                }
                MouseArea { anchors.fill: parent; onClicked: root.handle.launch(row.index) }
            }
        }
        Text { visible: root.results.length === 0; text: "nothing"; color: "#a0b0c0"; font.pixelSize: 12 }
    }
}
