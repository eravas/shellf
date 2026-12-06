pragma ComponentBehavior: Bound

import QtQuick
import "../common"

// Debug popover for any Contract: its label, state and detail as text, and one button per
// action. Behaviour (keyboard, focus, dismiss, idle close, sections, scrolling, placement)
// is common/PopoverBehavior.qml; this file is only the look.
PopoverBehavior {
    id: pop

    popWidth: 300
    padding: 8
    edgeGap: 0
    rowSpacing: 4
    buttonSpacing: 4
    surfaceColor: "white"

    // A detail value as one short line. Lists of objects (networks, devices) show as a
    // count: the buttons below list them.
    function show(v) {
        if (Array.isArray(v) && v.length > 0 && typeof v[0] === "object") return `${v.length} entries`;
        const s = v === null || v === undefined ? "—" : typeof v === "object" ? JSON.stringify(v) : String(v);
        return s.length > 90 ? s.slice(0, 89) + "…" : s;
    }

    header: Component {
        Text {
            property var ctx: null
            readonly property var c: ctx ? ctx.contract : null
            text: c ? `${c.name}: ${c.label}  (${c.state}, ${c.level})` : ""
            textFormat: Text.PlainText
            font.pixelSize: 14
            font.bold: true
            wrapMode: Text.WrapAnywhere
        }
    }

    body: Component {
        Column {
            id: lines
            property var ctx: null
            readonly property var c: ctx ? ctx.contract : null
            spacing: 4
            // A plain slider for any contract with a `set` action (Stage 10c): behaviour is
            // common/LevelSlider; this is only its look (a track, a handle, a focus frame).
            Loader {
                active: lines.c !== null && (lines.c.actions ?? []).some(a => a.id === "set" && a.role === "set")
                width: lines.width
                height: active ? 22 : 0
                sourceComponent: Component {
                    LevelSlider {
                        id: slider
                        contract: lines.c
                        inset: 4
                        Rectangle {
                            anchors.fill: parent
                            border.width: slider.activeFocus ? 3 : 1
                            border.color: "black"
                            opacity: slider.usable ? 1 : 0.4
                        }
                        Rectangle {
                            x: 4
                            y: parent.height / 2 - 1
                            width: (parent.width - 8) * slider.fraction
                            height: 3
                            color: "black"
                        }
                        Rectangle {
                            x: 4 + (parent.width - 8) * slider.fraction - 4
                            y: 3
                            width: 8
                            height: parent.height - 6
                            color: slider.pressed ? "#555555" : "black"
                        }
                    }
                }
            }
            Repeater {
                model: lines.c ? Object.keys(lines.c.detail).filter(k => !["items", "sections", "popups"].includes(k)) : []
                Text {
                    required property string modelData
                    width: lines.width
                    text: `${modelData}: ${pop.show(lines.c.detail[modelData])}`
                    textFormat: Text.PlainText
                    font.pixelSize: 11
                    wrapMode: Text.WrapAnywhere
                    visible: modelData !== "error" || lines.c.detail.error !== ""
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
            Text {
                width: parent.width
                text: headCol.head ? (headCol.head.level === "critical" ? "!! " : "") + headCol.head.title : ""
                textFormat: Text.PlainText
                font.pixelSize: 12
                font.bold: true
                elide: Text.ElideRight
            }
            Text {
                width: parent.width
                text: headCol.head ? headCol.head.body : ""
                textFormat: Text.PlainText
                visible: text !== ""
                font.pixelSize: 11
                wrapMode: Text.WrapAnywhere
                maximumLineCount: 3
                elide: Text.ElideRight
            }
        }
    }

    button: Component {
        Rectangle {
            id: face
            property var ctx: null
            width: txt.implicitWidth + 16
            height: 26
            border.width: ctx && ctx.focused ? 3 : 1
            border.color: "black"
            opacity: ctx && ctx.enabled ? 1 : 0.4
            Text {
                id: txt
                anchors.centerIn: parent
                text: face.ctx ? face.ctx.label : ""
                textFormat: Text.PlainText
                font.pixelSize: 13
            }
        }
    }

    footer: Component {
        Text {   // why buttons are disabled, each reason once
            property var ctx: null
            text: ctx ? ctx.reasons.join("\n") : ""
            textFormat: Text.PlainText
            font.pixelSize: 10
            opacity: 0.7
            wrapMode: Text.WrapAnywhere
        }
    }
}
