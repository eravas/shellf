import QtQuick

// A module plate: SurfaceFill with configurable fill ("default" | "alt" | "inverted" | hex | role)
// and optional pattern (defaults to tokens.decor.platePattern), border, and rounded corners.
SurfaceFill {
    id: root
    property bool compact: false
    property bool horizontal: false
    property var tile: null
    property string fill: "default"
    property string fallbackRole: "fill"
    property var basePattern: Tokens.ok ? Tokens.t.decor.platePattern : "none"
    property color basePatternColor: Tokens.ok ? Tokens.t.color.ink : "transparent"
    property color overrideBorderColor: "transparent"
    property bool hasOverrideBorder: false
    default property alias content: bodyItem.data
    readonly property real bw: Tokens.ok ? Tokens.t.border.plate : 0
    readonly property int inset: Math.ceil(bw)

    fillColor: Tokens.fillColor(tile && tile.fill ? tile.fill : fill, fallbackRole)
    pattern: tile && tile.pattern !== null && tile.pattern !== undefined ? tile.pattern : basePattern
    patternColor: tile && tile.patternColor ? Tokens.fillColor(tile.patternColor, "ink") : basePatternColor
    radius: Tokens.ok ? Tokens.t.radius.plate : 0
    borderWidth: bw
    borderColor: hasOverrideBorder ? overrideBorderColor : fillColor
    implicitWidth: bodyItem.x + bodyItem.implicitWidth + inset
    implicitHeight: bodyItem.y + bodyItem.implicitHeight + inset

    Item {
        id: bodyItem
        x: root.inset
        y: root.inset
        implicitWidth: childrenRect.width
        implicitHeight: childrenRect.height
        width: root.horizontal ? implicitWidth : Math.max(0, root.width - root.inset - root.inset)
        height: root.horizontal ? Math.max(0, root.height - root.inset - root.inset) : implicitHeight
    }
}
