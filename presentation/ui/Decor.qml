import QtQuick
import "ornament.mjs" as O

// Collapsible buffer/decor tile. Expands into free bar space and collapses cleanly before
// adjacent non-decor tiles shift. Shows a grid of + (ornament.mjs) when there is room,
// unless the tile or tokens.decor gives it a text or a pattern (text "": nothing, a bare spacer).
Item {
    id: root
    clip: true
    property var contract: null
    property var tile: null
    property var bar: null
    property bool compact: false
    property string edge: "left"
    readonly property bool horizontal: edge === "top" || edge === "bottom"
    readonly property bool expandable: false
    readonly property bool hidden: horizontal ? width <= 0 : height <= 0
    readonly property var tk: Tokens.ok ? Tokens.t : null
    readonly property var sp: tk ? tk.space.rail : null
    readonly property var c: tk ? tk.color : null
    readonly property var d: tk ? tk.decor : null
    readonly property real pad: tk ? Tokens.pick(tk.space.barPad, compact) : 0
    readonly property string labelText: tile && tile.text !== null && tile.text !== undefined
        ? tile.text : (d && d.decorText ? d.decorText : "")
    readonly property var pat: tile && tile.pattern !== null && tile.pattern !== undefined
        ? tile.pattern : (d ? d.decorTilePattern : "none")
    // Laid out at the length the tile has at rest and cut off as it gives way, so a panel opening
    // over it moves nothing in here.
    readonly property var rest: bar && tile ? bar.baseRect(tile.id) : null
    readonly property real restLength: rest ? (horizontal ? rest.width : rest.height) : 0
    readonly property bool ornate: !(tile && tile.text !== null && tile.text !== undefined) && labelText === ""
        && Tokens.patternSpec(pat).kind === "none"
        && sp !== null && restLength >= sp.minLength
    readonly property color fillCol: tile && tile.fill
        ? Tokens.fillColor(tile.fill, "transparent") : (c ? c.transparent : "transparent")
    readonly property color patCol: tile && tile.patternColor
        ? Tokens.fillColor(tile.patternColor, "inkGhost") : (c ? c.inkGhost : "transparent")
    visible: !hidden

    SurfaceFill {
        anchors {
            fill: parent
            leftMargin: root.horizontal ? 0 : root.pad
            rightMargin: root.horizontal ? 0 : root.pad
            topMargin: root.horizontal ? root.pad : 0
            bottomMargin: root.horizontal ? root.pad : 0
        }
        radius: root.tk ? root.tk.radius.plate : 0
        fillColor: root.fillCol
        pattern: root.pat
        patternColor: root.patCol
    }
    BText {
        id: marks
        // Two characters wide and as high: a mark and the space after it, so the grid is square.
        readonly property real step: one.advanceWidth + one.advanceWidth
        readonly property real inset: root.sp ? root.sp.pad + root.sp.pad : 0
        visible: root.ornate
        anchors.centerIn: parent
        role: "mono"; size: "ornament"; weight: "regular"
        color: root.c ? root.c.ink : "transparent"
        lineHeightMode: Text.FixedHeight
        lineHeight: step > 0 ? step : 1
        text: root.ornate ? O.grid(O.count(root.rest.width - inset, one.advanceWidth, step), O.count(root.rest.height - inset, one.advanceWidth, step)) : ""
        TextMetrics { id: one; font: marks.font; text: "+" }
    }
    Item {
        visible: root.labelText !== "" && root.sp !== null && (root.horizontal ? root.width >= root.sp.minLength : root.height >= root.sp.minLength)
        anchors.centerIn: parent
        width: root.horizontal ? code.implicitWidth : code.implicitHeight
        height: root.horizontal ? code.implicitHeight : code.implicitWidth
        BText {
            id: code
            anchors.centerIn: parent
            rotation: root.horizontal ? 0 : (root.sp ? root.sp.rotation : 0)
            role: "mono"; size: "rail"; spacing: "rail"
            color: root.c ? root.c.inkMuted : "transparent"
            text: root.labelText
        }
    }
}
