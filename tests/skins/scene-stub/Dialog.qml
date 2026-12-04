import QtQuick

// scene-stub's view for both secret dialogs (polkit and storage unlock, Stage 10d): a flat
// placeholder that exercises the API. The host (common/SecretDialog) keeps the window, the
// keys and the field (over secretSlot); this draws a title, the state, the slot and two
// buttons that call the handle. Which dialog: contract.name.
Rectangle {
    id: root
    required property var contract   // polkit or storage (view contract)
    property var skin: null
    required property var ui         // focus, canSubmit, empty, fieldFocused
    required property var handle     // cancel(), submit()
    readonly property Item secretSlot: slot
    readonly property var secretStyle: ({ color: "#203040", font: Qt.font({ pixelSize: 14 }), padX: 6 })
    readonly property bool polkit: contract.name === "polkit"
    readonly property string st: polkit ? contract.state : (contract.detail.unlock ? contract.detail.unlock.state : "")
    implicitWidth: 360
    implicitHeight: col.implicitHeight + 24
    color: "#203040"
    border.width: st === "retry" ? 3 : 0
    border.color: "#e0a040"

    Column {
        id: col
        x: 12
        y: 12
        width: root.width - 24
        spacing: 8
        Text { text: root.polkit ? "scene-stub: authenticate" : "scene-stub: unlock"; color: "#e8f0ec"; font.pixelSize: 15 }
        Text {
            width: parent.width
            text: root.polkit ? (root.contract.detail.message || "") : (root.contract.detail.unlock ? root.contract.detail.unlock.key : "")
            color: "#a0b0c0"
            font.pixelSize: 12
            wrapMode: Text.Wrap
        }
        Text { text: root.st + (root.st === "retry" ? " · try again" : ""); color: "#e0a040"; font.pixelSize: 12 }
        Rectangle {
            width: parent.width
            height: 30
            color: "#e8f0ec"
            border.width: root.ui.fieldFocused ? 2 : 0
            border.color: "#e0a040"
            Item { id: slot; anchors.fill: parent }
            Text { x: 6; anchors.verticalCenter: parent.verticalCenter; visible: root.ui.empty; text: "secret"; color: "#8090a0"; font.pixelSize: 13 }
        }
        Row {
            spacing: 8
            Repeater {
                model: ["cancel", "submit"]
                Rectangle {
                    id: b
                    required property string modelData
                    width: 90
                    height: 26
                    color: root.ui.focus === modelData ? "#e0a040" : "#304860"
                    Text { anchors.centerIn: parent; text: b.modelData; color: "#e8f0ec"; font.pixelSize: 12 }
                    MouseArea { anchors.fill: parent; onClicked: b.modelData === "cancel" ? root.handle.cancel() : root.handle.submit() }
                }
            }
        }
    }
}
