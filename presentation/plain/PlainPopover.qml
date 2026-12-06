pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Effects
import Quickshell
import "../common"
import "skin.mjs" as S

// Plain popover for any Contract. Behaviour (keyboard, focus, dismiss, idle close, sections,
// scrolling, placement) is common/PopoverBehavior.qml; this file is only the look, and reads
// only skin tokens. What it shows comes from skin data: a header (icon, name, label, state),
// a meter for a 0–100 field, the detail lines the skin names, and one button per action.
// A disabled action whose reason is "current" is drawn as selected (current workspace,
// profile, output), not as greyed out.
PopoverBehavior {
    id: pop
    required property var skin

    readonly property var t: (skin && skin.tokens) || S.EMPTY_TOKENS
    readonly property var entry: contract && skin && skin.icons ? skin.icons[contract.name] : null
    readonly property var snap: contract ? { state: contract.state, level: contract.level, label: contract.label, detail: contract.detail } : null
    readonly property var p: snap ? S.present(entry, snap) : null
    readonly property bool hasIcon: p !== null && p.icon !== "" && Quickshell.hasThemeIcon(p.icon)

    popWidth: t.popover.width
    padding: t.spacing.popoverPadding
    edgeGap: t.spacing.buttonGap
    rowSpacing: t.spacing.popoverGap
    buttonSpacing: t.spacing.buttonGap
    surfaceColor: "transparent"

    frame: Component {
        Rectangle {
            color: pop.t.colors.popover
            radius: pop.t.radii.popover
            border.width: 1
            border.color: pop.t.colors.popoverBorder
        }
    }

    header: Component {
        Row {
            id: head
            property var ctx: null
            readonly property var c: ctx ? ctx.contract : null
            readonly property real textWidth: (ctx ? ctx.width : 0) - pop.t.icon.popover - pop.t.spacing.popoverGap
            spacing: pop.t.spacing.popoverGap
            Item {
                visible: pop.hasIcon
                width: pop.t.icon.popover
                height: pop.t.icon.popover
                anchors.verticalCenter: parent.verticalCenter
                Image {
                    id: img
                    anchors.fill: parent
                    sourceSize: Qt.size(pop.t.icon.popover, pop.t.icon.popover)
                    source: pop.hasIcon ? Quickshell.iconPath(pop.p.icon) : ""
                    visible: false
                }
                MultiEffect {
                    anchors.fill: img
                    source: img
                    brightness: 1.0
                    colorization: 1.0
                    colorizationColor: pop.p ? (pop.t.colors[pop.p.color] ?? pop.t.colors.fg) : pop.t.colors.fg
                }
            }
            Column {
                Text {
                    text: head.c ? `${head.c.name.charAt(0).toUpperCase()}${head.c.name.slice(1)}  ${head.c.label}` : ""
                    textFormat: Text.PlainText
                    color: pop.t.colors.fg
                    font.pixelSize: pop.t.type.popoverTitle
                    font.bold: true
                    width: head.textWidth
                    elide: Text.ElideRight
                }
                Text {
                    text: head.c ? head.c.state + (head.c.detail.error ? ` · ${head.c.detail.error}` : "") : ""
                    textFormat: Text.PlainText
                    color: pop.p && head.c && head.c.level !== "normal" ? (pop.t.colors[pop.p.color] ?? pop.t.colors.dim) : pop.t.colors.dim
                    font.pixelSize: pop.t.type.popoverDim
                    width: head.textWidth
                    wrapMode: Text.WordWrap
                }
            }
        }
    }

    body: Component {
        Column {
            id: bodyCol
            property var ctx: null
            readonly property real w: ctx ? ctx.width : 0
            spacing: pop.t.spacing.popoverGap

            readonly property bool hasSet: (pop.contract?.actions ?? []).some(a => a.id === "set" && a.role === "set")
            Loader {
                active: bodyCol.hasSet && pop.contract !== null
                visible: active
                width: bodyCol.w
                height: active ? Math.max(18, pop.t.popover.meterHeight + 12) : 0
                sourceComponent: Component {
                    LevelSlider {
                        id: slider
                        contract: pop.contract
                        inset: 4
                        Rectangle {
                            anchors.fill: parent
                            radius: pop.t.radii.button
                            color: "transparent"
                            border.width: slider.activeFocus ? 2 : 0
                            border.color: pop.t.colors.focus
                            opacity: slider.usable ? 1 : 0.4
                        }
                        Rectangle {
                            x: 4
                            y: (parent.height - pop.t.popover.meterHeight) / 2
                            width: parent.width - 8
                            height: pop.t.popover.meterHeight
                            radius: pop.t.radii.meter
                            color: pop.t.colors.meterTrack
                            Rectangle {
                                width: parent.width * slider.fraction
                                height: parent.height
                                radius: parent.radius
                                color: pop.p ? (pop.t.colors[pop.p.color] ?? pop.t.colors.meterFill) : pop.t.colors.meterFill
                            }
                        }
                        Rectangle {
                            x: 4 + (parent.width - 8) * slider.fraction - 4
                            y: 2
                            width: 8
                            height: parent.height - 4
                            radius: pop.t.radii.meter
                            color: slider.pressed ? pop.t.colors.focus : pop.t.colors.fg
                        }
                    }
                }
            }
            Rectangle {   // read-only meter (e.g. battery)
                readonly property var v: !bodyCol.hasSet && pop.snap ? S.meter(pop.entry, pop.snap) : null
                visible: v !== null
                width: bodyCol.w
                height: pop.t.popover.meterHeight
                radius: pop.t.radii.meter
                color: pop.t.colors.meterTrack
                Rectangle {
                    width: parent.width * (parent.v ?? 0) / 100
                    height: parent.height
                    radius: parent.radius
                    color: pop.p ? (pop.t.colors[pop.p.color] ?? pop.t.colors.meterFill) : pop.t.colors.meterFill
                }
            }

            Repeater {   // detail lines the skin names
                model: pop.snap ? S.lines(pop.entry, pop.snap) : []
                Row {
                    required property var modelData
                    spacing: pop.t.spacing.popoverGap
                    Text {
                        text: parent.modelData.title
                        textFormat: Text.PlainText
                        color: pop.t.colors.dim
                        font.pixelSize: pop.t.type.popoverBody
                        width: bodyCol.w * 0.38
                        elide: Text.ElideRight
                    }
                    Text {
                        text: parent.modelData.value
                        textFormat: Text.PlainText
                        color: pop.t.colors.fg
                        font.pixelSize: pop.t.type.popoverBody
                        width: bodyCol.w * 0.62 - pop.t.spacing.popoverGap
                        wrapMode: Text.WrapAnywhere
                    }
                }
            }
        }
    }

    sectionHeader: Component {
        Column {
            id: headCol
            property var ctx: null
            readonly property var head: ctx ? ctx.head : null
            width: ctx ? ctx.width : 0
            topPadding: ctx && ctx.index > 0 ? pop.t.spacing.buttonGap : 0
            Text {
                width: parent.width
                text: headCol.head ? headCol.head.title : ""
                textFormat: Text.PlainText
                color: headCol.head && headCol.head.level === "critical" ? pop.t.colors.critical : pop.t.colors.fg
                font.pixelSize: pop.t.type.popoverBody
                font.bold: true
                elide: Text.ElideRight
            }
            Text {
                width: parent.width
                text: headCol.head ? headCol.head.body : ""
                textFormat: Text.PlainText
                visible: text !== ""
                color: pop.t.colors.dim
                font.pixelSize: pop.t.type.popoverDim
                wrapMode: Text.Wrap
                maximumLineCount: 3
                elide: Text.ElideRight
            }
        }
    }

    button: Component {
        Rectangle {
            id: face
            property var ctx: null
            readonly property bool current: ctx ? ctx.current : false
            readonly property real avail: ctx ? ctx.width : 0
            width: Math.min(avail, txt.implicitWidth + 2 * pop.t.spacing.buttonPadX)
            height: pop.t.popover.buttonHeight
            radius: pop.t.radii.button
            color: current ? pop.t.colors.focus : pop.t.colors.button
            border.width: ctx && ctx.focused ? 2 : 0
            border.color: pop.t.colors.focus
            Text {
                id: txt
                anchors.centerIn: parent
                width: Math.min(implicitWidth, face.avail - 2 * pop.t.spacing.buttonPadX)
                elide: Text.ElideRight
                text: face.ctx ? face.ctx.label : ""
                textFormat: Text.PlainText
                color: face.current ? pop.t.colors.popover : face.ctx && face.ctx.enabled ? pop.t.colors.buttonFg : pop.t.colors.buttonDisabledFg
                font.pixelSize: pop.t.type.button
                font.bold: face.current
            }
        }
    }

    footer: Component {
        Text {   // why buttons are disabled, each reason once
            property var ctx: null
            text: ctx ? ctx.reasons.join("\n") : ""
            color: pop.t.colors.dim
            font.pixelSize: pop.t.type.popoverDim
            wrapMode: Text.WordWrap
        }
    }
}
