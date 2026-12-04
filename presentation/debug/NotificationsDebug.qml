pragma ComponentBehavior: Bound

import QtQuick

// Debug notification card: one text card per popup. The view only (Stage 10d): the host
// (NotificationPopups.qml) keeps the window (top of the screen beside the bar, never the
// keyboard: the history popover is the keyboard path, SUPER+N), the stack and the mouse:
//   left click: the "default" action if the sender gave one, else dismiss
//   right click: hide (it stays in history)        ×: dismiss        buttons: its actions
// This marks × and the action buttons with hitRole.
Rectangle {
    id: card
    required property var notification
    property var skin: null
    required property var ui
    readonly property var n: notification
    readonly property real stackWidth: 340
    readonly property real stackSpacing: 6
    readonly property real marginTop: 8
    readonly property real marginSide: 0
    readonly property bool hasDefault: n.actions.some(a => a.id === "default")
    implicitHeight: body.implicitHeight + 16
    color: "white"
    border.width: n.urgency === "critical" ? 3 : 1
    border.color: "black"

    Column {
        id: body
        x: 8
        y: 8
        width: card.width - 16 - 24
        spacing: 3
        Text {
            width: body.width
            text: (card.n.urgency === "critical" ? "!! " : "") + `[${card.n.app || "?"}] ${card.n.summary}`
            textFormat: Text.PlainText
            font.pixelSize: 13
            font.bold: true
            wrapMode: Text.Wrap
            maximumLineCount: 2
            elide: Text.ElideRight
        }
        Text {
            width: body.width
            visible: card.n.bodyRich !== ""
            text: card.n.bodyRich
            textFormat: Text.StyledText   // b/i/u/br only (sanitized in the model)
            font.pixelSize: 12
            wrapMode: Text.Wrap
            maximumLineCount: 4
            elide: Text.ElideRight
        }
        Flow {
            width: body.width
            spacing: 4
            visible: card.n.actions.some(a => a.id !== "default")
            Repeater {
                model: card.n.actions.filter(a => a.id !== "default")
                Rectangle {
                    id: act
                    required property var modelData
                    readonly property string hitRole: "action:" + modelData.id
                    width: lbl.implicitWidth + 14
                    height: 22
                    border.width: 1
                    border.color: "black"
                    Text {
                        id: lbl
                        anchors.centerIn: parent
                        text: act.modelData.label || act.modelData.id
                        textFormat: Text.PlainText
                        font.pixelSize: 12
                    }
                }
            }
        }
    }
    Text {   // dismiss
        readonly property string hitRole: "dismiss"
        anchors.right: parent.right
        anchors.top: parent.top
        anchors.margins: 4
        width: 20
        height: 20
        horizontalAlignment: Text.AlignHCenter
        text: "×"
        font.pixelSize: 16
    }
}
