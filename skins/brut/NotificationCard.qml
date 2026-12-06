pragma ComponentBehavior: Bound

import QtQuick
import Quickshell

// brut's notification popup card (Stage 10e milestone 5): the view only. The host
// (NotificationPopups.qml) keeps the window, the stack and every click: left = the default
// action (else dismiss), right = hide to history; on a part marked hitRole "dismiss" or
// "action:<id>" that. This draws one card: a plate with the stipple edge (critical: the
// magenta stripe), the app as a mono code, the summary, the body, the actions, ×.
Rectangle {
    id: card
    required property var notification
    required property var skin
    required property var ui
    readonly property var n: notification
    readonly property var tk: Tokens.ok ? Tokens.t : null
    readonly property var sp: tk ? tk.space.card : null
    readonly property var c: tk ? tk.color : null
    readonly property bool critical: n.urgency === "critical"
    readonly property real stackWidth: sp ? sp.width : 0
    readonly property real stackSpacing: sp ? sp.marginTop : 0
    readonly property real marginTop: sp ? sp.marginTop : 0
    readonly property real marginSide: sp ? sp.marginSide : 0
    readonly property string pic: n.image !== "" ? n.image : n.icon !== "" && Quickshell.hasThemeIcon(n.icon) ? Quickshell.iconPath(n.icon) : ""
    readonly property real edge: tk ? tk.edge.expanded : 0

    implicitHeight: Math.max(body.implicitHeight, pic !== "" && sp ? sp.icon : 0) + (sp ? sp.pad + sp.pad : 0)
    radius: tk ? tk.radius.plate : 0
    color: !c ? "transparent" : card.ui.hovered ? c.plateHover : c.panel
    border.width: tk ? tk.border.plate : 0
    border.color: !c ? "transparent" : critical ? c.critical : c.plateBorder
    clip: true

    RoundTile {
        anchors { left: parent.left; top: parent.top; bottom: parent.bottom; margins: card.border.width }
        pattern: card.critical ? "critical" : "notice"
        radius: "plate"
    }
    Image {
        id: picture
        x: card.edge + (card.sp ? card.sp.pad : 0)
        y: card.sp ? card.sp.pad : 0
        width: card.pic !== "" && card.sp ? card.sp.icon : 0
        height: width
        sourceSize: Qt.size(width, height)
        fillMode: Image.PreserveAspectFit
        source: card.pic
        visible: card.pic !== ""
        asynchronous: true
    }
    Column {
        id: body
        x: picture.x + (picture.visible && card.sp ? picture.width + card.sp.pad : 0)
        y: card.sp ? card.sp.pad : 0
        width: card.width - x - (card.sp ? card.sp.gap + card.sp.gap + card.sp.close : 0)
        spacing: card.sp ? card.sp.gap : 0
        BText {
            width: body.width
            visible: text !== ""
            elide: Text.ElideRight
            textFormat: Text.PlainText
            role: "mono"; size: "cardApp"; weight: "bold"
            color: !card.c ? "transparent" : card.critical ? card.c.critical : card.c.panelSub
            text: (card.n.app ?? "").toUpperCase()
        }
        BText {
            width: body.width
            elide: Text.ElideRight
            textFormat: Text.PlainText
            role: "ui"; size: "cardSummary"; weight: "bold"
            color: card.c ? card.c.panelInk : "transparent"
            text: card.n.summary
        }
        BText {
            width: body.width
            visible: text !== ""
            wrapMode: Text.Wrap
            maximumLineCount: card.tk ? card.tk.space.panel.bodyLines : 1
            elide: Text.ElideRight
            textFormat: Text.StyledText
            role: "ui"; size: "cardBody"; weight: "regular"
            color: card.c ? card.c.panelInk : "transparent"
            text: card.n.bodyRich
        }
        Flow {
            width: body.width
            spacing: card.sp ? card.sp.gap : 0
            visible: (card.n.actions ?? []).some(a => a.id !== "default")
            Repeater {
                model: (card.n.actions ?? []).filter(a => a.id !== "default")
                Rectangle {
                    id: act
                    required property var modelData
                    readonly property string hitRole: "action:" + modelData.id
                    width: label.implicitWidth + (card.sp ? card.sp.actionPadX + card.sp.actionPadX : 0)
                    height: card.sp ? card.sp.actionHeight : 0
                    radius: card.tk ? card.tk.radius.small : 0
                    color: !card.c ? "transparent" : card.ui.hoverRole === hitRole ? card.c.notice : card.c.panelItem
                    border.width: card.tk ? card.tk.border.row : 0
                    border.color: card.c ? card.c.panelItemBorder : "transparent"
                    BText {
                        id: label
                        anchors.centerIn: parent
                        role: "mono"; size: "button"; weight: "bold"
                        color: !card.c ? "transparent" : card.ui.hoverRole === act.hitRole ? card.c.noticeInk : card.c.panelInk
                        text: (act.modelData.label || act.modelData.id).toUpperCase()
                    }
                }
            }
        }
    }
    Item {   // ×: dismiss
        readonly property string hitRole: "dismiss"
        anchors { top: parent.top; right: parent.right; margins: card.sp ? card.sp.gap : 0 }
        width: card.sp ? card.sp.close : 0
        height: width
        Icon {
            anchors.centerIn: parent
            name: "close"
            size: parent.width
            ink: !card.c ? "transparent" : card.ui.hoverRole === "dismiss" ? card.c.critical : card.c.panelSub
        }
    }
}
