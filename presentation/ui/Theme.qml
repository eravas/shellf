import QtQuick

// Standalone theme toggle tile: full-width button toggling light/dark scheme on click.
Item {
    id: root
    required property var contract
    property var tile: null
    property var bar: null
    property bool compact: false
    property string edge: "left"
    readonly property bool horizontal: edge === "top" || edge === "bottom"
    readonly property bool expandable: false
    readonly property bool hidden: contract.state === "absent"
    readonly property var tk: Tokens.ok ? Tokens.t : null
    readonly property var sp: tk ? tk.space.power : null
    readonly property real preferredLength: sp ? (horizontal ? Tokens.pick(sp.horizontalWidth, compact) : sp.height) : 0
    implicitWidth: horizontal ? preferredLength : 0
    implicitHeight: horizontal ? 0 : preferredLength
    visible: !hidden
    readonly property var c: tk ? tk.color : null
    readonly property real pad: tk ? Tokens.pick(tk.space.barPad, compact) : 0
    readonly property bool isDark: contract.state === "dark"

    SurfaceFill {
        id: face
        x: root.horizontal ? 0 : root.pad
        y: root.horizontal ? root.pad : 0
        width: root.horizontal ? root.preferredLength : Math.max(0, root.width - root.pad - root.pad)
        height: root.horizontal ? Math.max(0, root.height - root.pad - root.pad) : (root.sp ? root.sp.height : 0)
        radius: root.tk ? root.tk.radius.plate : 0
        fillColor: root.tile && root.tile.fill
            ? Tokens.fillColor(root.tile.fill, "invertedFill")
            : (!root.c ? "transparent" : root.isDark ? root.c.slotOccupied : root.c.invertedFill)
        pattern: root.tile && root.tile.pattern !== null && root.tile.pattern !== undefined ? root.tile.pattern : "none"
        patternColor: root.tile && root.tile.patternColor
            ? Tokens.fillColor(root.tile.patternColor, "invertedInk")
            : (!root.c ? "transparent" : root.isDark ? root.c.slotOccupiedInk : root.c.invertedInk)
        borderWidth: root.tk ? root.tk.border.plate : 0
        borderColor: fillColor
        Icon {
            anchors.centerIn: parent
            name: root.isDark ? "themeLight" : "themeDark"
            heavy: true
            size: root.sp ? root.sp.icon : 0
            ink: !root.c ? "transparent" : root.isDark ? root.c.slotOccupiedInk : root.c.invertedInk
        }
        MouseArea {
            anchors.fill: parent
            cursorShape: Qt.PointingHandCursor
            onClicked: root.contract.invoke("toggle", {})
        }
    }
}
