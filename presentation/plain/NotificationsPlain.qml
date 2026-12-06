pragma ComponentBehavior: Bound

import QtQuick
import Quickshell
import "skin.mjs" as S

// Plain notification card: the view only (Stage 10d). The host (NotificationPopups.qml)
// keeps the window, the stack and every click (left: default action or dismiss; right: hide
// to history; × and action buttons, which this marks with hitRole); this draws one card from
// the skin's tokens. The sender's image wins over its icon; a theme icon the theme lacks is
// left out (never requested, so no warning). API: NotificationPopups.qml.
Rectangle {
    id: card
    required property var notification
    required property var skin
    required property var ui
    readonly property var n: notification
    readonly property var t: (skin && skin.tokens) || S.EMPTY_TOKENS
    readonly property real stackWidth: t.popover.cardWidth
    readonly property real stackSpacing: t.spacing.popoverGap
    readonly property real marginTop: t.spacing.popoverGap
    readonly property real marginSide: t.spacing.buttonGap
    readonly property bool hasDefault: n.actions.some(a => a.id === "default")
    readonly property string pic: n.image !== "" ? n.image
        : n.icon !== "" && Quickshell.hasThemeIcon(n.icon) ? Quickshell.iconPath(n.icon) : ""
    implicitHeight: Math.max(body.implicitHeight, pic !== "" ? card.t.popover.cardIcon : 0) + 2 * card.t.spacing.popoverPadding
    radius: card.t.radii.popover
    color: card.t.colors.popover
    border.width: n.urgency === "critical" ? 2 : 1
    border.color: n.urgency === "critical" ? card.t.colors.critical : card.t.colors.popoverBorder

    Image {
        id: picture
        x: card.t.spacing.popoverPadding
        y: card.t.spacing.popoverPadding
        width: card.pic !== "" ? card.t.popover.cardIcon : 0
        height: card.t.popover.cardIcon
        sourceSize: Qt.size(card.t.popover.cardIcon, card.t.popover.cardIcon)
        fillMode: Image.PreserveAspectFit
        source: card.pic
        visible: card.pic !== ""
        asynchronous: true
    }
    Column {
        id: body
        x: picture.x + (picture.visible ? picture.width + card.t.spacing.popoverGap : 0)
        y: card.t.spacing.popoverPadding
        width: card.width - x - card.t.spacing.popoverPadding - 18
        spacing: 2
        Text {
            width: body.width
            text: card.n.app
            visible: text !== ""
            textFormat: Text.PlainText
            color: card.t.colors.dim
            font.pixelSize: card.t.type.popoverDim
            elide: Text.ElideRight
        }
        Text {
            width: body.width
            text: card.n.summary
            textFormat: Text.PlainText
            color: card.n.urgency === "critical" ? card.t.colors.critical : card.t.colors.fg
            font.pixelSize: card.t.type.popoverBody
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
            color: card.t.colors.fg
            font.pixelSize: card.t.type.popoverBody
            wrapMode: Text.Wrap
            maximumLineCount: 4
            elide: Text.ElideRight
        }
        Flow {
            width: body.width
            topPadding: 4
            spacing: card.t.spacing.buttonGap
            visible: card.n.actions.some(a => a.id !== "default")
            Repeater {
                model: card.n.actions.filter(a => a.id !== "default")
                Rectangle {
                    id: act
                    required property var modelData
                    readonly property string hitRole: "action:" + modelData.id
                    width: lbl.implicitWidth + 2 * card.t.spacing.buttonPadX
                    height: card.t.popover.buttonHeight
                    radius: card.t.radii.button
                    color: card.t.colors.button
                    Text {
                        id: lbl
                        anchors.centerIn: parent
                        text: act.modelData.label || act.modelData.id
                        textFormat: Text.PlainText
                        color: card.t.colors.buttonFg
                        font.pixelSize: card.t.type.button
                    }
                }
            }
        }
    }
    Text {   // dismiss
        readonly property string hitRole: "dismiss"
        anchors.right: parent.right
        anchors.top: parent.top
        anchors.margins: card.t.spacing.buttonGap
        width: 18
        height: 18
        horizontalAlignment: Text.AlignHCenter
        text: "×"
        color: card.t.colors.dim
        font.pixelSize: card.t.type.popoverTitle
    }
}
