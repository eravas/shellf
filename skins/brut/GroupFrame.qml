pragma ComponentBehavior: Bound

import QtQuick

// The dock monolith (CARGO 06 SYS), behind the bottom group: one warm-black plate around the
// dock rows, its cargo strip above the first row (not in compact), a divider between rows.
// The power button below the rows stays outside it. Other groups get no frame. The host
// places this around the group's regions as they are now and gives their rects (`rects`,
// relative to this item), so it follows a push or an expansion.
Item {
    id: root
    required property string group
    property var skin: null
    property bool expanded: false
    property bool compact: false
    property var rects: ({})
    readonly property real margin: 0
    visible: group === "bottom" && rows.length > 0

    readonly property var rows: Object.keys(rects).filter(n => n !== "power").map(n => rects[n]).sort((a, b) => a.y - b.y)
    readonly property real rowsTop: rows.length > 0 ? rows[0].y : 0
    readonly property real rowsEnd: rows.length > 0 ? rows[rows.length - 1].y + rows[rows.length - 1].height : 0
    readonly property real pad: Tokens.ok ? Tokens.pick(Tokens.t.space.barPad, compact) : 0
    readonly property real bw: Tokens.ok ? Tokens.t.border.plate : 0
    readonly property real strip: !compact && Tokens.ok ? Tokens.t.space.strip.height : 0
    readonly property real topOverflow: Math.ceil(strip + bw)

    Rectangle {
        id: plate
        x: root.pad
        width: root.width - root.pad - root.pad
        y: root.rowsTop - root.strip - root.bw
        height: root.rowsEnd - y + root.bw
        radius: Tokens.ok ? Tokens.t.radius.plate : 0
        color: Tokens.ok ? Tokens.t.color.dock : "transparent"
        border.width: root.bw
        border.color: Tokens.ok ? Tokens.t.color.plateBorder : "transparent"
        CargoStrip {
            visible: !root.compact
            anchors { left: parent.left; right: parent.right; top: parent.top; margins: root.bw }
            code: Tokens.ok ? Tokens.t.codes.dock : ["", ""]
            color: Tokens.ok ? Tokens.t.color.dockStrip : "transparent"
            cornerRadius: Math.max(0, plate.radius - root.bw)
        }
    }
    Repeater {   // a divider in the gap each row leaves at its top (the first: the strip's edge)
        model: root.compact ? root.rows.slice(1) : root.rows
        Rectangle {
            required property var modelData
            x: root.pad + root.bw
            width: root.width - x - x
            y: modelData.y
            height: Tokens.ok ? Tokens.t.border.divider : 0
            color: Tokens.ok ? Tokens.t.color.dockDivider : "transparent"
        }
    }
}
