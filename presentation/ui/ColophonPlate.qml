pragma ComponentBehavior: Bound

import QtQuick

// Codex Liber VI: the specification, read from the tokens in use (never a copy of them).
Column {
    id: root
    readonly property var tk: Tokens.ok ? Tokens.t : null
    readonly property var col: tk ? tk.color : null
    readonly property var rows: {
        if (!tk) return [];
        const m = tk.motion, x = m.crossfade, b = tk.bar, o = tk.opacity;
        const curve = (c) => `(${c.join(", ")})`;
        return [
            ["SCHEME", tk.scheme],
            ["DISPLAY", Tokens.family("display")],
            ["INTERFACE", tk.type.family.ui],
            ["MONO", tk.type.family.mono],
            ["RADIUS", `plate ${tk.radius.plate} · small ${tk.radius.small}`],
            ["BORDER", `plate ${tk.border.plate} · row ${tk.border.row} · divider ${tk.border.divider}`],
            ["BAR", `${b.expanded} / ${b.compact} side · ${b.horizontal} / ${b.horizontalCompact} top, bottom`],
            ["PANEL", `${b.panelWidth} wide`],
            ["EXPAND", `${m.expandMs} ms ${curve(m.expandCurve)}`],
            ["COLLAPSE", `${m.collapseMs} ms ${curve(m.collapseCurve)}`],
            ["CROSSFADE", `row out ${x.rowOutMs} · body in +${x.contentInDelayMs}, ${x.contentInMs} ms`],
            ["GAUGE", `${m.peek.ms} ms · holds ${m.peek.holdMs} ms`],
            ["OPACITY", Object.keys(o).map(k => `${k} ${o[k]}`).join(" · ")],
        ];
    }

    Repeater {
        model: root.rows
        Item {
            id: row
            required property var modelData
            width: root.width
            height: value.implicitHeight + (root.tk ? root.tk.space.panel.pad + root.tk.space.panel.pad : 0)
            BText {
                id: key
                anchors.top: value.top
                width: root.width / 4   // token-lint: allow (the key takes a quarter)
                role: "mono"; size: "code"; weight: "bold"
                color: root.col ? root.col.inkMuted : "transparent"
                text: row.modelData[0]
            }
            BText {
                id: value
                anchors { left: key.right; right: parent.right; verticalCenter: parent.verticalCenter }
                wrapMode: Text.Wrap
                role: "mono"; size: "panelBody"; weight: "medium"
                color: root.col ? root.col.ink : "transparent"
                text: row.modelData[1]
            }
            Rectangle {
                anchors { left: parent.left; right: parent.right; bottom: parent.bottom }
                height: root.tk ? root.tk.border.hairline : 0
                color: root.col ? root.col.line : "transparent"
            }
        }
    }
}
