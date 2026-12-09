pragma ComponentBehavior: Bound

import QtQuick
import "patterns.mjs" as Pat

// Generalized surface primitive: solid colour fill + optional dynamic Canvas pattern.
// When `pattern` resolves to kind "none" (the default), zero Canvas is instantiated.
Rectangle {
    id: root
    property color fillColor: Tokens.ok ? Tokens.t.color.surface : "transparent"
    property var pattern: "none"
    property color patternColor: Tokens.ok ? Tokens.t.color.ink : "transparent"
    property real borderWidth: 0
    property color borderColor: "transparent"

    readonly property var spec: Tokens.patternSpec(pattern)
    readonly property bool hasPattern: spec !== null && spec.kind !== "none"
    readonly property real rTL: topLeftRadius > 0 ? topLeftRadius : radius
    readonly property real rTR: topRightRadius > 0 ? topRightRadius : radius
    readonly property real rBR: bottomRightRadius > 0 ? bottomRightRadius : radius
    readonly property real rBL: bottomLeftRadius > 0 ? bottomLeftRadius : radius

    color: fillColor
    border.width: borderWidth
    border.color: borderColor

    Loader {
        id: patLoader
        anchors.fill: parent
        active: root.hasPattern && width > 0 && height > 0
        sourceComponent: Canvas {
            id: cv
            renderStrategy: Canvas.Cooperative
            readonly property var radii: ({ tl: root.rTL, tr: root.rTR, br: root.rBR, bl: root.rBL })
            readonly property var patSpec: root.spec
            readonly property color patColor: root.patternColor
            function repaint() {
                if (available && width > 0 && height > 0) requestPaint();
            }
            onAvailableChanged: repaint()
            onWidthChanged: repaint()
            onHeightChanged: repaint()
            onRadiiChanged: repaint()
            onPatSpecChanged: repaint()
            onPatColorChanged: repaint()
            onPaint: {
                const ctx = getContext("2d");
                Pat.paintPattern(ctx, width, height, radii, patSpec, String(patColor));
            }
        }
    }
}
