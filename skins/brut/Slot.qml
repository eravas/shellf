pragma ComponentBehavior: Bound

import QtQuick

// One workspace slot (changes.md "Keep from CARGO"): current = warm black + orange glyph +
// a corner mark; occupied = plate + a presence pip; empty = dashed and translucent; urgent =
// magenta + hatch + "!". Optional glyphSize, labelText, and focused let WorkspacePanel.qml
// reuse the exact same slot look at panel tile scale.
Rectangle {
    id: root
    property int number: 1
    property string slotState: "empty"
    property var action: null
    property real glyphSize: Tokens.ok ? Tokens.t.space.workspace.glyph : 0
    property string labelText: ""
    property bool focused: false
    property color focusColor: Tokens.ok ? Tokens.t.color.focusAccent : "transparent"
    signal activated()

    readonly property var tk: Tokens.ok ? Tokens.t : null
    readonly property var c: tk ? tk.color : null
    readonly property var sp: tk ? tk.space.workspace : null
    readonly property bool empty: slotState === "empty"
    readonly property color ink: !c ? "transparent"
        : slotState === "current" ? c.slotCurrentInk
        : slotState === "urgent" ? c.slotUrgentInk
        : slotState === "occupied" ? c.slotOccupiedInk
        : c.slotEmptyInk

    radius: tk ? tk.radius.small : 0
    color: !c ? "transparent" : slotState === "current" ? c.slotCurrent : slotState === "urgent" ? c.slotUrgent : slotState === "occupied" ? c.slotOccupied : c.slotEmpty
    border.width: !tk ? 0 : focused ? tk.space.panel.focusRing : empty ? 0 : tk.border.slot
    border.color: !c ? "transparent" : focused ? focusColor : color
    clip: true

    RoundTile { visible: root.slotState === "urgent"; anchors.fill: parent; kind: "fill"; pattern: "urgent"; radius: "small" }
    RoundTile { visible: root.empty; anchors.fill: parent; kind: "dash"; pattern: "emptyDash"; radius: "small" }
    Item {
        anchors {
            left: parent.left
            right: parent.right
            top: parent.top
            bottom: root.labelText !== "" ? slotLbl.top : parent.bottom
        }
        Glyph5x5 {
            anchors.centerIn: parent
            number: root.number
            size: root.glyphSize
            ink: root.ink
        }
    }
    Rectangle {   // current: the corner mark
        visible: root.slotState === "current"
        x: root.sp ? root.sp.markInset + root.border.width : 0
        y: x
        width: root.sp ? root.sp.mark : 0
        height: width
        color: root.c ? root.c.slotCurrentMark : "transparent"
    }
    Rectangle {   // occupied: the presence pip
        visible: root.slotState === "occupied"
        anchors { right: parent.right; bottom: parent.bottom; margins: root.sp ? root.sp.pipInset + root.border.width : 0 }
        width: root.sp ? root.sp.pip : 0
        height: width
        color: root.c ? root.c.slotPip : "transparent"
    }
    BText {   // urgent: "!"
        visible: root.slotState === "urgent"
        anchors { top: parent.top; right: parent.right; rightMargin: root.sp ? root.sp.bangInset : 0 }
        role: "mono"; size: "slotMark"
        color: root.c ? root.c.slotUrgentMark : "transparent"
        text: root.tk ? root.tk.codes.words.urgent : ""
    }
    BText {
        id: slotLbl
        visible: root.labelText !== ""
        anchors {
            left: parent.left
            right: parent.right
            bottom: parent.bottom
            margins: root.sp ? root.sp.panelPad : 0
        }
        horizontalAlignment: Text.AlignHCenter
        elide: Text.ElideRight
        role: "mono"; size: "code"; weight: root.slotState === "current" ? "bold" : "medium"
        color: root.ink
        text: root.labelText
    }
    MouseArea {
        anchors.fill: parent
        cursorShape: root.action && root.action.enabled ? Qt.PointingHandCursor : Qt.ArrowCursor
        onClicked: root.activated()
    }
}
