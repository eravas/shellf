pragma ComponentBehavior: Bound

import QtQuick

// The dock plate behind the bottom group's system rows (excluding power).
// Other groups get no frame. Follows a push or an expansion via `rects`.
Item {
    id: root
    required property string group
    property bool expanded: false
    property bool compact: false
    property var rects: ({})
    readonly property real margin: 0
    visible: group === "bottom" && rows.length > 0

    readonly property var tk: Tokens.ok ? Tokens.t : null
    readonly property var c: tk ? tk.color : null
    readonly property var rows: Object.keys(rects).filter(n => n !== "power").map(n => rects[n]).sort((a, b) => a.y - b.y)
    readonly property real rowsTop: rows.length > 0 ? rows[0].y : 0
    readonly property real rowsEnd: rows.length > 0 ? rows[rows.length - 1].y + rows[rows.length - 1].height : 0
    readonly property real pad: tk ? Tokens.pick(tk.space.barPad, compact) : 0
    readonly property real bw: tk ? tk.border.plate : 0
    readonly property real topOverflow: Math.ceil(bw)

    SurfaceFill {
        id: plate
        x: root.pad
        width: root.width - root.pad - root.pad
        y: root.rowsTop - root.bw
        height: root.rowsEnd - y + root.bw
        radius: root.tk ? root.tk.radius.plate : 0
        fillColor: root.c ? root.c.invertedFill : "transparent"
        pattern: root.tk ? root.tk.decor.dockPattern : "none"
        patternColor: root.c ? root.c.invertedInk : "transparent"
        borderWidth: root.bw
        borderColor: fillColor
    }
    Repeater {
        model: root.rows.slice(1)
        Rectangle {
            required property var modelData
            x: root.pad + root.bw
            width: root.width - x - x
            y: modelData.y
            height: root.tk ? root.tk.border.divider : 0
            color: root.c ? root.c.invertedDivider : "transparent"
        }
    }
}
