pragma ComponentBehavior: Bound

import QtQuick
import "yearScale.mjs" as Y

// The decor tile's own drawing: the year as a ruled scale, like the limb of an instrument, the
// part that has passed inked in and a pointer at today. It changes once a day and never moves.
// `along`: the bar's direction; the ticks stand on the bottom, or on a vertical bar on the left.
Item {
    id: root
    property string iso: ""            // the clock contract's date
    property bool along: true

    readonly property var tk: Tokens.ok ? Tokens.t : null
    readonly property var col: tk ? tk.color : null
    readonly property var sp: tk ? tk.space.scale ?? null : null
    readonly property var day: Y.dayAt(iso)
    readonly property real pad: sp ? sp.pad : 0
    readonly property real length: Math.max(0, (along ? width : height) - pad - pad)
    readonly property real cell: length / 12   // token-lint: allow (months)
    readonly property bool named: along ? sp !== null && cell >= sp.named : true

    // A mark on the scale: `at` 0 to 1 along it, `tall` up from its foot.
    component Mark: Rectangle {
        property real at: 0
        property real tall: 0
        property real thick: root.tk ? root.tk.border.hairline : 0
        readonly property real pos: Math.round(root.pad + at * root.length - thick / 2)   // token-lint: allow (centred)
        x: root.along ? pos : 0
        y: root.along ? root.height - tall : pos
        width: root.along ? thick : tall
        height: root.along ? tall : thick
    }

    Repeater {
        model: Y.ticks()
        Mark {
            required property var modelData
            at: modelData.at
            tall: !root.sp ? 0 : modelData.month ? root.sp.month : root.sp.tick
            color: !root.col ? "transparent" : root.day && modelData.at <= root.day.at ? root.col.inkMuted : root.col.frame
        }
    }
    Mark {
        visible: root.day !== null
        at: root.day ? root.day.at : 0
        tall: root.sp ? root.sp.pointer : 0
        thick: root.sp ? root.sp.pointerWidth : 0
        color: root.col ? root.col.accent : "transparent"
    }
    Repeater {
        model: 12   // token-lint: allow (months)
        BText {
            id: name
            required property int index
            readonly property bool now: root.day !== null && root.day.month === index
            readonly property real mid: root.pad + (index + 0.5) * root.cell   // token-lint: allow (the month's middle)
            readonly property real foot: root.sp ? root.sp.pointer : 0
            x: Math.round(root.along ? mid - width / 2 : foot + (root.width - foot - width) / 2)   // token-lint: allow (centred)
            y: Math.round(root.along ? (root.height - foot - height) / 2 : mid - height / 2)   // token-lint: allow (centred)
            role: "mono"; size: "code"; weight: now ? "bold" : "medium"
            color: !root.col ? "transparent" : now ? root.col.ink : root.col.inkMuted
            text: {
                const m = Qt.locale().standaloneMonthName(index, Locale.ShortFormat).replace(".", "").toUpperCase();
                return root.named ? m : m.slice(0, 1);
            }
        }
    }
}
