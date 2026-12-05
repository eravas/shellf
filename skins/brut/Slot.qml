import QtQuick

// One workspace slot (changes.md "Keep from CARGO"): current = warm black + orange glyph +
// a corner mark; occupied = plate + a presence pip; empty = dashed and translucent; urgent =
// magenta + hatch + "!". 5 px corners.
Rectangle {
    id: root
    property int number: 1
    property string slotState: "empty"
    property var action: null
    signal activated()
    readonly property var c: Tokens.ok ? Tokens.t.color : null
    readonly property var sp: Tokens.ok ? Tokens.t.space.workspace : null
    readonly property bool empty: slotState === "empty"

    radius: Tokens.ok ? Tokens.t.radius.small : 0
    color: !c ? "transparent" : slotState === "current" ? c.slotCurrent : slotState === "urgent" ? c.slotUrgent : slotState === "occupied" ? c.slotOccupied : c.slotEmpty
    border.width: empty || !Tokens.ok ? 0 : Tokens.t.border.slot
    border.color: c ? c.slotBorder : "transparent"
    clip: true

    RoundTile { visible: root.slotState === "urgent"; anchors.fill: parent; kind: "fill"; pattern: "urgent"; radius: "small" }
    RoundTile { visible: root.empty; anchors.fill: parent; kind: "dash"; pattern: "emptyDash"; radius: "small" }
    Glyph5x5 {
        anchors.centerIn: parent
        number: root.number
        ink: !root.c ? "transparent" : root.slotState === "current" ? root.c.slotCurrentInk : root.slotState === "urgent" ? root.c.slotUrgentInk
            : root.slotState === "occupied" ? root.c.slotOccupiedInk : root.c.slotEmptyInk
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
        text: Tokens.ok ? Tokens.t.codes.words.urgent : ""
    }
    MouseArea {
        anchors.fill: parent
        cursorShape: root.action && root.action.enabled ? Qt.PointingHandCursor : Qt.ArrowCursor
        onClicked: root.activated()
    }
}
