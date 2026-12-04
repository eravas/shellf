pragma ComponentBehavior: Bound

import QtQuick
import "../common"
import Quickshell
import Quickshell.Wayland

// Debug notification popups: one text card per popup, stacked at the top of the screen
// beside the bar. They never take the keyboard (the history popover is the keyboard path,
// SUPER+N). Mouse, per card:
//   left click: the "default" action if the sender gave one, else dismiss
//   right click: hide (it stays in history)        ×: dismiss        buttons: its actions
PanelWindow {
    FrameProbe { name: "notifications" }   // frames rendered, for the idle test (FrameMeter)
    id: win
    required property var contract   // notifications
    required property string edge    // the bar's: "left" | "right"
    readonly property var d: contract.detail
    readonly property var cards: d.popups.map(id => d.items.find(n => n.id === id)).filter(n => n)

    anchors {
        left: edge === "left"
        right: edge === "right"
        top: true
    }
    margins.top: 8
    implicitWidth: 340
    implicitHeight: stack.implicitHeight
    exclusionMode: ExclusionMode.Normal   // beside the bar's exclusive zone, not over it
    exclusiveZone: 0
    color: "transparent"
    WlrLayershell.namespace: "shellf-notifications"
    WlrLayershell.layer: WlrLayer.Overlay
    WlrLayershell.keyboardFocus: WlrKeyboardFocus.None

    function run(id, arg) { win.contract.invoke(id, arg); }

    Column {
        id: stack
        width: win.implicitWidth
        spacing: 6
        Repeater {
            model: win.cards
            Rectangle {
                id: card
                required property var modelData
                readonly property var n: modelData
                readonly property bool hasDefault: n.actions.some(a => a.id === "default")
                width: stack.width
                height: body.implicitHeight + 16
                color: "white"
                border.width: n.urgency === "critical" ? 3 : 1
                border.color: "black"

                MouseArea {
                    anchors.fill: parent
                    acceptedButtons: Qt.LeftButton | Qt.RightButton
                    onClicked: (m) => {
                        if (m.button === Qt.RightButton) win.run("hide", { id: card.n.id });
                        else if (card.hasDefault) win.run("invoke", { id: card.n.id, action: "default" });
                        else win.run("dismiss", { id: card.n.id });
                    }
                }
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
                                MouseArea {
                                    anchors.fill: parent
                                    onClicked: win.run("invoke", { id: card.n.id, action: act.modelData.id })
                                }
                            }
                        }
                    }
                }
                Text {   // dismiss
                    anchors.right: parent.right
                    anchors.top: parent.top
                    anchors.margins: 4
                    width: 20
                    height: 20
                    horizontalAlignment: Text.AlignHCenter
                    text: "×"
                    font.pixelSize: 16
                    MouseArea {
                        anchors.fill: parent
                        onClicked: win.run("dismiss", { id: card.n.id })
                    }
                }
            }
        }
    }
}
