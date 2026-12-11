pragma ComponentBehavior: Bound

import QtQuick

// A module plate: SurfaceFill with configurable fill ("default" | "alt" | "inverted" | hex | role),
// optional CARGO header strip (tag + index), pattern, border, and rounded corners.
SurfaceFill {
    id: root
    property bool compact: false
    property bool horizontal: false
    property var tile: null
    property string fill: "default"
    property string fallbackRole: "surface"
    property string stripTag: ""
    property string stripIndex: ""
    property string mark: ""          // Tokens.markRole(): colours the header, or the plate when it has none
    property var basePattern: Tokens.ok ? Tokens.t.decor.platePattern : "none"
    property color basePatternColor: Tokens.ok ? Tokens.t.color.ink : "transparent"
    property color overrideBorderColor: "transparent"
    property bool hasOverrideBorder: false
    default property alias content: bodyItem.data

    readonly property var tk: Tokens.ok ? Tokens.t : null
    readonly property var c: tk ? tk.color : null
    readonly property var spStrip: tk ? tk.space.strip : null
    readonly property real bw: tk ? tk.border.plate : 0
    readonly property int inset: Math.ceil(bw)
    // A short wide header fits a narrow rail, a tall one doesn't fit a thin bar: compact drops it
    // only on a horizontal bar. `condensed`: the tile was cut short for want of room.
    property bool condensed: false
    readonly property bool showStrip: !condensed && (!compact || !horizontal) && stripTag !== ""
    readonly property real stripH: showStrip && !horizontal && spStrip ? spStrip.height : 0
    readonly property real stripW: showStrip && horizontal && spStrip ? spStrip.horizontalWidth : 0
    readonly property real divSize: showStrip && tk ? tk.border.divider : 0
    readonly property string effectiveFill: tile && tile.fill ? tile.fill : fill
    readonly property bool filled: mark !== "" && !showStrip
    readonly property color stripBg: !c ? "transparent"
        : mark !== "" ? c[mark]
        : effectiveFill === "alt" ? c.transparent
        : effectiveFill === "inverted" ? c.well
        : c.recess
    readonly property color stripInk: !c ? "transparent"
        : mark !== "" ? Tokens.roleInk(mark)
        : effectiveFill === "alt" ? c.altInk
        : effectiveFill === "inverted" ? c.wellInk
        : c.ink
    readonly property color stripDiv: !c ? "transparent"
        : effectiveFill === "inverted" ? Tokens.alpha(c.wellInk, "tint")
        : effectiveFill === "alt" ? Tokens.alpha(c.altInk, "tint")
        : c.line
    // What text and dividers on the plate itself use.
    readonly property color bodyInk: !c ? "transparent"
        : filled ? Tokens.roleInk(mark)
        : effectiveFill === "inverted" ? c.wellInk
        : effectiveFill === "alt" ? c.altInk
        : c.ink
    readonly property real innerRadius: Math.max(0, radius - inset)

    fillColor: filled && c ? c[mark] : Tokens.fillColor(effectiveFill, fallbackRole)
    pattern: tile && tile.pattern !== null && tile.pattern !== undefined ? tile.pattern : basePattern
    patternColor: tile && tile.patternColor ? Tokens.fillColor(tile.patternColor, "ink") : basePatternColor
    radius: tk ? tk.radius.plate : 0
    borderWidth: bw
    borderColor: hasOverrideBorder ? overrideBorderColor : fillColor
    implicitWidth: bodyItem.x + bodyItem.implicitWidth + inset
    implicitHeight: bodyItem.y + bodyItem.implicitHeight + inset

    Rectangle {
        id: stripRect
        visible: root.showStrip
        x: root.inset
        y: root.inset
        width: root.horizontal ? root.stripW : Math.max(0, root.width - root.inset - root.inset)
        height: root.horizontal ? Math.max(0, root.height - root.inset - root.inset) : root.stripH
        topLeftRadius: root.innerRadius
        topRightRadius: root.horizontal ? 0 : root.innerRadius
        bottomLeftRadius: root.horizontal ? root.innerRadius : 0
        color: root.stripBg
        clip: true

        Row {
            visible: !root.horizontal
            anchors {
                left: parent.left
                leftMargin: root.spStrip ? root.spStrip.padX : 0
                verticalCenter: parent.verticalCenter
            }
            spacing: root.spStrip ? root.spStrip.gap : 0
            BText {
                visible: root.stripIndex !== ""
                role: "mono"; size: "rail"; weight: "bold"; spacing: "rail"
                color: !root.c ? "transparent" : root.mark !== "" || root.effectiveFill === "alt" ? root.stripInk : root.c.accent
                text: root.stripIndex
            }
            BText {
                role: "mono"; size: "rail"; weight: "bold"; spacing: "rail"
                color: root.stripInk
                text: root.stripTag
            }
        }
        Row {
            visible: !root.horizontal && !root.compact   // no room beside the code
            anchors {
                right: parent.right
                rightMargin: root.spStrip ? root.spStrip.padX : 0
                verticalCenter: parent.verticalCenter
            }
            spacing: root.spStrip ? root.spStrip.barGap : 0
            Repeater {
                model: 3   // token-lint: allow (3-bar stencil mark)
                Rectangle {
                    required property int index
                    width: root.spStrip ? (index === 1 ? root.spStrip.barW : Math.max(1, root.spStrip.barW - 1)) : 0
                    height: root.spStrip ? root.spStrip.barH : 0
                    color: root.stripInk
                }
            }
        }
        BText {
            visible: root.horizontal
            anchors.centerIn: parent
            rotation: root.tk ? root.tk.space.rail.rotation : 0
            role: "mono"; size: "rail"; weight: "bold"; spacing: "rail"
            color: root.stripInk
            text: root.stripTag
        }
    }

    Rectangle {
        visible: root.showStrip
        x: root.horizontal ? (root.inset + root.stripW) : root.inset
        y: root.horizontal ? root.inset : (root.inset + root.stripH)
        width: root.horizontal ? root.divSize : Math.max(0, root.width - root.inset - root.inset)
        height: root.horizontal ? Math.max(0, root.height - root.inset - root.inset) : root.divSize
        color: root.stripDiv
    }

    Item {
        id: bodyItem
        x: root.inset + (root.horizontal ? (root.stripW + root.divSize) : 0)
        y: root.inset + (root.horizontal ? 0 : (root.stripH + root.divSize))
        implicitWidth: childrenRect.width
        implicitHeight: childrenRect.height
        width: root.horizontal ? implicitWidth : Math.max(0, root.width - root.inset - root.inset)
        height: root.horizontal ? Math.max(0, root.height - root.inset - root.inset) : implicitHeight
    }
}
