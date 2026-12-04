pragma ComponentBehavior: Bound

import QtQuick
import "../common"
import QtQuick.Effects
import Quickshell
import Quickshell.Wayland

// Plain notification popups. Behaviour is NotificationsDebug's (left click: default action
// or dismiss; right click: hide to history; ×: dismiss; buttons: actions; no keyboard);
// the look comes from the skin's tokens. The sender's image wins over its icon; a theme
// icon the theme lacks is left out (never requested, so no warning).
PanelWindow {
    FrameProbe { name: "notifications" }   // frames rendered, for the idle test (FrameMeter)
    id: win
    required property var contract   // notifications
    required property string edge
    required property var skin
    readonly property var t: skin.tokens
    readonly property var d: contract.detail
    readonly property var cards: d.popups.map(id => d.items.find(n => n.id === id)).filter(n => n)

    anchors {
        left: edge === "left"
        right: edge === "right"
        top: true
    }
    margins.top: t.spacing.popoverGap
    margins.left: edge === "left" ? t.spacing.buttonGap : 0
    margins.right: edge === "right" ? t.spacing.buttonGap : 0
    implicitWidth: t.popover.cardWidth
    implicitHeight: stack.implicitHeight
    exclusionMode: ExclusionMode.Normal
    exclusiveZone: 0
    color: "transparent"
    WlrLayershell.namespace: "shellf-notifications"
    WlrLayershell.layer: WlrLayer.Overlay
    WlrLayershell.keyboardFocus: WlrKeyboardFocus.None

    function run(id, arg) { win.contract.invoke(id, arg); }

    Column {
        id: stack
        width: win.implicitWidth
        spacing: win.t.spacing.popoverGap
        Repeater {
            model: win.cards
            Rectangle {
                id: card
                required property var modelData
                readonly property var n: modelData
                readonly property bool hasDefault: n.actions.some(a => a.id === "default")
                readonly property string pic: n.image !== "" ? n.image
                    : n.icon !== "" && Quickshell.hasThemeIcon(n.icon) ? Quickshell.iconPath(n.icon) : ""
                width: stack.width
                height: Math.max(body.implicitHeight, pic !== "" ? win.t.popover.cardIcon : 0) + 2 * win.t.spacing.popoverPadding
                radius: win.t.radii.popover
                color: win.t.colors.popover
                border.width: n.urgency === "critical" ? 2 : 1
                border.color: n.urgency === "critical" ? win.t.colors.critical : win.t.colors.popoverBorder

                MouseArea {
                    anchors.fill: parent
                    acceptedButtons: Qt.LeftButton | Qt.RightButton
                    onClicked: (m) => {
                        if (m.button === Qt.RightButton) win.run("hide", { id: card.n.id });
                        else if (card.hasDefault) win.run("invoke", { id: card.n.id, action: "default" });
                        else win.run("dismiss", { id: card.n.id });
                    }
                }
                Image {
                    id: picture
                    x: win.t.spacing.popoverPadding
                    y: win.t.spacing.popoverPadding
                    width: card.pic !== "" ? win.t.popover.cardIcon : 0
                    height: win.t.popover.cardIcon
                    sourceSize: Qt.size(win.t.popover.cardIcon, win.t.popover.cardIcon)
                    fillMode: Image.PreserveAspectFit
                    source: card.pic
                    visible: card.pic !== ""
                    asynchronous: true
                }
                Column {
                    id: body
                    x: picture.x + (picture.visible ? picture.width + win.t.spacing.popoverGap : 0)
                    y: win.t.spacing.popoverPadding
                    width: card.width - x - win.t.spacing.popoverPadding - 18
                    spacing: 2
                    Text {
                        width: body.width
                        text: card.n.app
                        visible: text !== ""
                        textFormat: Text.PlainText
                        color: win.t.colors.dim
                        font.pixelSize: win.t.type.popoverDim
                        elide: Text.ElideRight
                    }
                    Text {
                        width: body.width
                        text: card.n.summary
                        textFormat: Text.PlainText
                        color: card.n.urgency === "critical" ? win.t.colors.critical : win.t.colors.fg
                        font.pixelSize: win.t.type.popoverBody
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
                        color: win.t.colors.fg
                        font.pixelSize: win.t.type.popoverBody
                        wrapMode: Text.Wrap
                        maximumLineCount: 4
                        elide: Text.ElideRight
                    }
                    Flow {
                        width: body.width
                        topPadding: 4
                        spacing: win.t.spacing.buttonGap
                        visible: card.n.actions.some(a => a.id !== "default")
                        Repeater {
                            model: card.n.actions.filter(a => a.id !== "default")
                            Rectangle {
                                id: act
                                required property var modelData
                                width: lbl.implicitWidth + 2 * win.t.spacing.buttonPadX
                                height: win.t.popover.buttonHeight
                                radius: win.t.radii.button
                                color: win.t.colors.button
                                Text {
                                    id: lbl
                                    anchors.centerIn: parent
                                    text: act.modelData.label || act.modelData.id
                                    textFormat: Text.PlainText
                                    color: win.t.colors.buttonFg
                                    font.pixelSize: win.t.type.button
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
                    anchors.margins: win.t.spacing.buttonGap
                    width: 18
                    height: 18
                    horizontalAlignment: Text.AlignHCenter
                    text: "×"
                    color: win.t.colors.dim
                    font.pixelSize: win.t.type.popoverTitle
                    MouseArea {
                        anchors.fill: parent
                        onClicked: win.run("dismiss", { id: card.n.id })
                    }
                }
            }
        }
    }
}
