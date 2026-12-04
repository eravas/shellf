pragma ComponentBehavior: Bound

import QtQuick

// brut's background (Stage 10e milestone 5): shellf owns the wallpaper. A plain field, the
// lock ground's concrete (warm black in dark), with the decal language at its edges: + marks
// in the corners, a tick ladder and the stencil code. Static: it never changes after load.
// (An image from config can come later, if the owner supplies one.)
Rectangle {
    id: root
    required property var screen
    required property var barState
    required property var transitions   // the host's API name (BackgroundHost); it shadows Item.transitions (qmllint warns)
    property var skin: null
    property var options: ({})
    readonly property var tk: Tokens.ok ? Tokens.t : null
    readonly property var sp: tk ? tk.space.lock : null
    readonly property var c: tk ? tk.color : null
    color: c ? c.lockGround : "transparent"

    Repeater {
        model: 4   // token-lint: allow (four corners)
        BText {
            required property int index
            x: index % 2 === 0 ? (root.sp ? root.sp.markInset : 0) : root.width - width - (root.sp ? root.sp.markInset : 0)   // token-lint: allow (corner index)
            y: index < 2 ? (root.sp ? root.sp.markInset : 0) : root.height - height - (root.sp ? root.sp.markInset : 0)   // token-lint: allow (corner index)
            role: "mono"; size: "rail"
            color: root.c ? root.c.lockMark : "transparent"
            text: root.tk ? root.tk.codes.railMark : ""
        }
    }
    Item {
        anchors { right: parent.right; rightMargin: root.sp ? root.sp.markInset : 0; bottom: parent.bottom; bottomMargin: root.sp ? root.sp.markInset + root.sp.markInset : 0 }
        width: stencil.implicitHeight
        height: stencil.implicitWidth
        BText {
            id: stencil
            anchors.centerIn: parent
            rotation: root.tk ? root.tk.space.rail.rotation : 0
            role: "mono"; size: "rail"; spacing: "rail"
            color: root.c ? root.c.railText : "transparent"
            text: root.tk ? root.tk.codes.rail : ""
        }
    }
    Tile {
        anchors { right: parent.right; rightMargin: root.sp ? root.sp.markInset : 0; top: parent.top; topMargin: root.sp ? root.sp.markInset + root.sp.markInset : 0 }
        width: root.sp ? root.sp.tickWidth : 0
        height: root.sp ? root.sp.tickLength : 0
        pattern: "railTicks"
    }
}
