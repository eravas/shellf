pragma ComponentBehavior: Bound

import QtQuick
import "tokens.mjs" as K

// A workspace glyph (changes.md §5): the 5×5 grid for workspace `number` from tokens.glyphs,
// drawn as rectangles in `ink`. Nothing here knows the shapes: they are data the owner will
// replace. A missing or malformed glyph draws the number instead and logs why, once (only
// for a real slot, number ≥ 1: a list row that isn't a workspace has number 0).
Item {
    id: root
    property int number: 1
    property color ink: Tokens.ok ? Tokens.t.color.ink : "transparent"
    property real size: Tokens.ok ? Tokens.t.space.workspace.glyph : 0
    readonly property var cells: Tokens.ok ? K.glyphFor(Tokens.t.glyphCells, number) : null
    readonly property int grid: 5                       // token-lint: allow (the glyph format is 5×5, changes.md §5)
    readonly property real cell: size / grid
    implicitWidth: size
    implicitHeight: size

    readonly property var activeCells: {
        if (!cells) return [];
        const out = [];
        for (let i = 0; i < cells.length; i++) if (cells[i] === true) out.push(i);
        return out;
    }

    Repeater {
        model: root.activeCells
        Rectangle {
            required property int modelData
            x: (modelData % root.grid) * root.cell
            y: Math.floor(modelData / root.grid) * root.cell
            width: root.cell
            height: root.cell
            color: root.ink
        }
    }
    BText {
        visible: root.cells === null
        anchors.centerIn: parent
        role: "mono"
        size: "slotMark"
        color: root.ink
        text: String(root.number)
    }
    onCellsChanged: if (Tokens.ok && cells === null && number > 0) Tokens.once(K.glyphNote({ glyphs: Tokens.t.glyphs }, number))
    Component.onCompleted: if (Tokens.ok && cells === null && number > 0) Tokens.once(K.glyphNote({ glyphs: Tokens.t.glyphs }, number))
}
