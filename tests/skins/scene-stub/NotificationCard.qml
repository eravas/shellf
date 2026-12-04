import QtQuick

// scene-stub's notification card (Stage 10d): a flat placeholder. The host
// (NotificationPopups.qml) keeps the window, the stack and every click; this draws one card
// and marks × and the action buttons with hitRole, which is all a view can say about input.
Rectangle {
    id: card
    required property var notification
    property var skin: null
    required property var ui         // hovered, hoverRole, pressed
    readonly property var n: notification
    readonly property real stackWidth: 320
    readonly property real stackSpacing: 4
    readonly property real marginTop: 4
    readonly property real marginSide: 4
    implicitHeight: col.implicitHeight + 16
    color: n.urgency === "critical" ? "#602020" : "#203040"
    border.width: ui.hovered ? 2 : 0
    border.color: "#e0a040"

    Column {
        id: col
        x: 8
        y: 8
        width: card.width - 40
        spacing: 4
        Text { width: parent.width; text: card.n.summary; color: "#e8f0ec"; font.pixelSize: 13; elide: Text.ElideRight; textFormat: Text.PlainText }
        Text { width: parent.width; visible: text !== ""; text: card.n.bodyRich; color: "#a0b0c0"; font.pixelSize: 12; wrapMode: Text.Wrap; textFormat: Text.StyledText; maximumLineCount: 3 }
        Row {
            spacing: 4
            Repeater {
                model: card.n.actions.filter(a => a.id !== "default")
                Rectangle {
                    id: act
                    required property var modelData
                    readonly property string hitRole: "action:" + modelData.id
                    width: t.implicitWidth + 12
                    height: 22
                    color: card.ui.hoverRole === hitRole ? "#e0a040" : "#304860"
                    Text { id: t; anchors.centerIn: parent; text: act.modelData.label || act.modelData.id; color: "#e8f0ec"; font.pixelSize: 11; textFormat: Text.PlainText }
                }
            }
        }
    }
    Rectangle {
        readonly property string hitRole: "dismiss"
        anchors.right: parent.right
        anchors.top: parent.top
        anchors.margins: 4
        width: 20
        height: 20
        color: card.ui.hoverRole === "dismiss" ? "#e0a040" : "transparent"
        Text { anchors.centerIn: parent; text: "x"; color: "#e8f0ec"; font.pixelSize: 13 }
    }
}
