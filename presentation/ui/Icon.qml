pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Shapes

// A line icon from tokens (icon.<name>: SVG path data on a viewBox x viewBox grid), stroked
// in `ink`; `fill` (icon.<name>) is drawn filled on top, for a battery's charge block.
Item {
    id: root
    property string name: ""
    property string fill: ""
    property color ink: Tokens.ok ? Tokens.t.color.ink : "transparent"
    property bool heavy: false
    property real size: Tokens.ok ? Tokens.t.space.row.icon : 0
    readonly property real box: Tokens.ok ? Tokens.t.icon.viewBox : 1
    implicitWidth: size
    implicitHeight: size
    width: size
    height: size

    Shape {
        width: root.box
        height: root.box
        transformOrigin: Item.TopLeft
        scale: root.size / root.box
        preferredRendererType: Shape.CurveRenderer
        ShapePath {
            strokeColor: root.ink
            strokeWidth: Tokens.ok ? (root.heavy ? Tokens.t.icon.strokeHeavy : Tokens.t.icon.stroke) : 0
            fillColor: Tokens.ok ? Tokens.t.color.transparent : "transparent"
            capStyle: ShapePath.FlatCap
            joinStyle: ShapePath.MiterJoin
            PathSvg { path: Tokens.ok && root.name !== "" ? Tokens.t.icon[root.name] ?? "" : "" }
        }
    }
    Loader {
        active: root.fill !== ""
        sourceComponent: Shape {
            width: root.box
            height: root.box
            transformOrigin: Item.TopLeft
            scale: root.size / root.box
            preferredRendererType: Shape.CurveRenderer
            ShapePath {
                strokeWidth: -1   // token-lint: allow (no outline stroke on fill shape)
                fillColor: root.ink
                PathSvg { path: Tokens.ok && root.fill !== "" ? Tokens.t.icon[root.fill] ?? "" : "" }
            }
        }
    }
}
