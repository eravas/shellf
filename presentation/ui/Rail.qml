import QtQuick

// Collapsible buffer/decor span between bar groups. Stripped by default: shows a SurfaceFill
// pattern only when tokens.decor.decorTilePattern !== "none" and rotated text only when
// tokens.decor.decorText !== "".
Item {
    id: root
    clip: true
    property bool compact: false
    property string edge: "left"
    readonly property var tk: Tokens.ok ? Tokens.t : null
    readonly property var sp: tk ? tk.space.rail : null
    readonly property var c: tk ? tk.color : null
    readonly property var d: tk ? tk.decor : null
    readonly property string labelText: d && d.decorText ? d.decorText : ""
    readonly property var pat: d ? d.decorTilePattern : "none"
    visible: height > 0

    SurfaceFill {
        anchors.fill: parent
        fillColor: root.c ? root.c.transparent : "transparent"
        pattern: root.pat
        patternColor: root.c ? root.c.decorMark : "transparent"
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
