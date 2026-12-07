import QtQuick

// Collapsible buffer/decor tile. Expands into free bar space and collapses cleanly before
// adjacent non-decor tiles shift. Reads tokens.decor defaults unless overridden per tile.
Item {
    id: root
    clip: true
    property var contract: null
    property var tile: null
    property var bar: null
    property bool compact: false
    property string edge: "left"
    readonly property bool expandable: false
    readonly property bool hidden: height <= 0
    readonly property var tk: Tokens.ok ? Tokens.t : null
    readonly property var sp: tk ? tk.space.rail : null
    readonly property var c: tk ? tk.color : null
    readonly property var d: tk ? tk.decor : null
    readonly property real pad: tk ? Tokens.pick(tk.space.barPad, compact) : 0
    readonly property string labelText: tile && tile.text !== null && tile.text !== undefined
        ? tile.text : (d && d.decorText ? d.decorText : "")
    readonly property var pat: tile && tile.pattern !== null && tile.pattern !== undefined
        ? tile.pattern : (d ? d.decorTilePattern : "none")
    readonly property color fillCol: tile && tile.fill
        ? Tokens.fillColor(tile.fill, "transparent") : (c ? c.transparent : "transparent")
    readonly property color patCol: tile && tile.patternColor
        ? Tokens.fillColor(tile.patternColor, "decorMark") : (c ? c.decorMark : "transparent")
    visible: height > 0

    SurfaceFill {
        anchors { fill: parent; leftMargin: root.pad; rightMargin: root.pad }
        radius: root.tk ? root.tk.radius.plate : 0
        fillColor: root.fillCol
        pattern: root.pat
        patternColor: root.patCol
    }
    Item {
        visible: root.labelText !== "" && root.sp !== null && root.height >= root.sp.minLength
        anchors.centerIn: parent
        width: code.implicitHeight
        height: code.implicitWidth
        BText {
            id: code
            anchors.centerIn: parent
            rotation: root.sp ? root.sp.rotation : 0
            role: "mono"; size: "rail"; spacing: "rail"
            color: root.c ? root.c.decorInk : "transparent"
            text: root.labelText
        }
    }
}
