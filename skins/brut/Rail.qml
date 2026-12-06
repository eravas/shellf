import QtQuick

// The dead-space decal rail (CARGO), in the free span between the top modules and the dock
// (the host's spacer): + marks at both ends, a tick ladder and a vertical stencil code.
// Decoration only, static; hidden when the span is shorter than rail.minLength. It stops
// short of the dock's cargo strip, which hangs above the first dock row.
Item {
    id: root
    clip: true
    property var skin: null
    property bool compact: false
    property string edge: "left"
    readonly property var sp: Tokens.ok ? Tokens.t.space.rail : null
    readonly property var c: Tokens.ok ? Tokens.t.color : null
    readonly property real stripRoom: Tokens.ok && !compact ? Tokens.t.space.strip.height + Tokens.t.border.plate : 0
    visible: sp !== null && height - stripRoom >= sp.minLength

    Item {
        anchors { fill: parent; bottomMargin: root.stripRoom
            topMargin: root.sp ? root.sp.pad : 0; leftMargin: root.sp ? Tokens.pick(Tokens.t.space.barPad, root.compact) + root.sp.padX : 0 }
        anchors.rightMargin: anchors.leftMargin
        Item {
            id: topMarks
            anchors { left: parent.left; right: parent.right; top: parent.top }
            height: mark.implicitHeight
            BText { id: mark; anchors.left: parent.left; role: "mono"; size: "rail"; color: root.c ? root.c.railMark : "transparent"; text: Tokens.ok ? Tokens.t.codes.railMark : "" }
            BText { anchors.right: parent.right; role: "mono"; size: "rail"; color: root.c ? root.c.railMark : "transparent"; text: Tokens.ok ? Tokens.t.codes.railMark : "" }
        }
        Item {
            anchors { left: parent.left; right: parent.right; bottom: parent.bottom; bottomMargin: root.sp ? root.sp.pad : 0 }
            height: mark.implicitHeight
            BText { anchors.left: parent.left; role: "mono"; size: "rail"; color: root.c ? root.c.railMark : "transparent"; text: Tokens.ok ? Tokens.t.codes.railMark : "" }
            BText { anchors.right: parent.right; role: "mono"; size: "rail"; color: root.c ? root.c.railMark : "transparent"; text: Tokens.ok ? Tokens.t.codes.railMark : "" }
        }
        Column {
            anchors.centerIn: parent
            spacing: root.sp ? root.sp.gap : 0
            Tile {
                anchors.horizontalCenter: parent.horizontalCenter
                width: root.sp ? root.sp.tickWidth : 0
                height: root.sp ? root.sp.tickLength : 0
                pattern: "railTicks"
            }
            Item {   // the stencil code, read bottom to top
                anchors.horizontalCenter: parent.horizontalCenter
                width: code.implicitHeight
                height: code.implicitWidth
                BText {
                    id: code
                    anchors.centerIn: parent
                    rotation: root.sp ? root.sp.rotation : 0
                    role: "mono"; size: "rail"; spacing: "rail"
                    color: root.c ? root.c.railText : "transparent"
                    text: Tokens.ok ? Tokens.t.codes.rail : ""
                }
            }
        }
    }
}
