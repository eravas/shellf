import QtQuick

// Power menu action tile: full-width accent button. Click opens power panel.
Item {
    id: root
    required property var contract
    property var tile: null
    property var bar: null
    property bool compact: false
    property string edge: "left"
    readonly property bool horizontal: edge === "top" || edge === "bottom"
    property bool expanded: false
    readonly property bool expandedOverlay: true
    readonly property var expandFrom: ({ x: face.x, y: face.y, width: face.width, height: face.height })
    readonly property bool hidden: contract.state === "absent"
    readonly property var tk: Tokens.ok ? Tokens.t : null
    readonly property var sp: tk ? tk.space.power : null
    readonly property real preferredLength: sp ? (horizontal ? Tokens.pick(sp.horizontalWidth, compact) : sp.height) : 0
    implicitWidth: horizontal ? preferredLength : width
    implicitHeight: horizontal ? height : preferredLength
    visible: !hidden
    readonly property var c: tk ? tk.color : null
    readonly property real pad: tk ? Tokens.pick(tk.space.barPad, compact) : 0
    readonly property var host: root.bar

    SurfaceFill {
        id: face
        x: root.horizontal ? 0 : root.pad
        y: root.horizontal ? root.pad : 0
        width: root.horizontal ? root.preferredLength : Math.max(0, root.width - root.pad - root.pad)
        height: root.horizontal ? Math.max(0, root.height - root.pad - root.pad) : (root.sp ? root.sp.height : 0)
        radius: root.tk ? root.tk.radius.plate : 0
        fillColor: root.tile && root.tile.fill ? Tokens.fillColor(root.tile.fill, "accent")
            : !root.c ? "transparent" : root.contract.state === "error" ? root.c.critical : root.c.accent
        pattern: root.tile && root.tile.pattern !== null && root.tile.pattern !== undefined ? root.tile.pattern : "none"
        patternColor: root.tile && root.tile.patternColor ? Tokens.fillColor(root.tile.patternColor, "accentInk")
            : !root.c ? "transparent" : root.c.accentInk
        borderWidth: root.tk ? root.tk.border.plate : 0
        borderColor: fillColor
        Icon {
            anchors.centerIn: parent
            name: "power"
            heavy: true
            size: root.sp ? root.sp.icon : 0
            ink: !root.c ? "transparent" : root.contract.state === "error" ? root.c.criticalInk : root.c.accentInk
        }
        Press { host: root.host; contract: root.contract; tileId: root.tile ? root.tile.id : "" }
    }
}
