pragma ComponentBehavior: Bound

import QtQuick

// One workspace slot: current = invertedFill + accent glyph; occupied = fill;
// empty = translucent; urgent = critical + optional pattern.
SurfaceFill {
    id: root
    property int number: 1
    property string slotState: "empty"
    property var action: null
    property real glyphSize: Tokens.ok ? Tokens.t.space.workspace.glyph : 0
    property string labelText: ""
    property bool focused: false
    property color focusColor: Tokens.ok ? Tokens.t.color.accent : "transparent"
    signal activated()
    readonly property string hitRole: `slot:${number}`

    readonly property var tk: Tokens.ok ? Tokens.t : null
    readonly property var c: tk ? tk.color : null
    readonly property var sp: tk ? tk.space.workspace : null
    readonly property bool empty: slotState === "empty"
    readonly property color ink: !c ? "transparent"
        : slotState === "current" ? c.accent
        : slotState === "urgent" ? c.criticalInk
        : slotState === "occupied" ? c.ink
        : Tokens.alpha(c.altInk, "muted")

    radius: tk ? tk.radius.small : 0
    fillColor: !c ? "transparent" : slotState === "current" ? c.well : slotState === "urgent" ? c.critical : slotState === "occupied" ? c.surface : Tokens.alpha(c.well, "empty")
    pattern: !tk ? "none" : slotState === "urgent" ? tk.decor.indicator.urgent : empty ? tk.decor.indicator.emptySlot : "none"
    patternColor: ink
    borderWidth: !tk ? 0 : focused ? tk.space.panel.focusRing : empty ? 0 : tk.border.slot
    borderColor: !c ? "transparent" : focused ? focusColor : fillColor
    clip: true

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
