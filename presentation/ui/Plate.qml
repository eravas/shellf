import QtQuick

// A module plate: SurfaceFill with configurable fill ("default" | "alt" | "inverted" | hex | role)
// and optional pattern (defaults to tokens.decor.platePattern), border, and rounded corners.
SurfaceFill {
    id: root
    property bool compact: false
    property string fill: "default"
    property string fallbackRole: "fill"
    property color overrideBorderColor: "transparent"
    property bool hasOverrideBorder: false
    default property alias content: bodyItem.data
    readonly property real bw: Tokens.ok ? Tokens.t.border.plate : 0
    readonly property int inset: Math.ceil(bw)

    fillColor: Tokens.fillColor(fill, fallbackRole)
    pattern: Tokens.ok ? Tokens.t.decor.platePattern : "none"
    patternColor: Tokens.ok ? Tokens.t.color.ink : "transparent"
    radius: Tokens.ok ? Tokens.t.radius.plate : 0
    borderWidth: bw
    borderColor: hasOverrideBorder ? overrideBorderColor : fillColor
    implicitHeight: bodyItem.y + bodyItem.implicitHeight + inset

    Item {
        id: bodyItem
        x: root.inset
        y: root.inset
        width: root.width - root.inset - root.inset
        implicitHeight: childrenRect.height
        height: implicitHeight
    }
}
