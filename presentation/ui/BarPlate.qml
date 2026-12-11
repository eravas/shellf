pragma ComponentBehavior: Bound

import QtQuick

// Codex Liber V: the bar as it is laid out now, to scale on its screen, and under it the strip
// alone with each tile's code (decor dashed). `info`: { tiles: Bar.tileInfo(), width, height,
// edge, thickness } of the focused screen's bar.
Column {
    id: root
    property var info: null
    readonly property var tk: Tokens.ok ? Tokens.t : null
    readonly property var col: tk ? tk.color : null
    readonly property bool horizontal: !!info && (info.edge === "top" || info.edge === "bottom")
    readonly property var tiles: info ? info.tiles.filter(t => !t.hidden && t.width > 0 && t.height > 0) : []
    readonly property real k: info && info.width > 0 ? Math.min(width / info.width, 260 / info.height) : 0   // token-lint: allow (the screen's height on the page)
    function code(t) {
        const s = tk ? tk.codes.group[t.type] ?? tk.codes.strip[t.type] : null;
        return s ? s[1] : tk && tk.codes.plain && tk.codes.plain[t.type] ? tk.codes.plain[t.type] : t.type.slice(0, 3).toUpperCase();   // token-lint: allow (three-letter code)
    }
    spacing: tk ? tk.space.lock.gap : 0

    component Tile: Rectangle {
        property var tile: null
        radius: root.tk ? root.tk.border.bar : 0
        color: !root.col || !tile ? "transparent" : tile.decor ? "transparent" : tile.type === "workspaces" ? root.col.alt : root.col.surface
        border.width: root.tk ? root.tk.border.hairline : 0
        border.color: !root.col || !tile ? "transparent" : tile.decor ? root.col.line : root.col.frame
    }

    Rectangle {
        anchors.horizontalCenter: parent.horizontalCenter
        width: root.info ? Math.round(root.info.width * root.k) : 0
        height: root.info ? Math.round(root.info.height * root.k) : 0
        color: root.col ? root.col.ground : "transparent"
        border.width: root.tk ? root.tk.border.plate : 0
        border.color: root.col ? root.col.frame : "transparent"
        radius: root.tk ? root.tk.radius.small : 0
        Repeater {
            model: root.tiles
            Tile {
                required property var modelData
                tile: modelData
                x: modelData.x * root.k
                y: modelData.y * root.k
                width: Math.max(1, modelData.width * root.k)
                height: Math.max(1, modelData.height * root.k)
            }
        }
    }

    Repeater {
        model: root.tiles
        Item {
            id: row
            required property var modelData
            required property int index
            readonly property real len: root.horizontal ? modelData.width : modelData.height
            readonly property real full: root.info ? (root.horizontal ? root.info.width : root.info.height) : 1
            width: root.width
            height: name.implicitHeight + (root.tk ? root.tk.space.panel.lineGap : 0)
            BText {
                id: name
                width: root.tk ? root.tk.space.dialog.fieldHeight + root.tk.space.dialog.fieldHeight : 0
                role: "mono"; size: "code"; weight: "bold"
                color: !root.col ? "transparent" : row.modelData.decor ? root.col.inkGhost : root.col.ink
                text: row.modelData.decor ? "····" : root.code(row.modelData)
            }
            Tile {
                tile: row.modelData
                color: !root.col || row.modelData.decor ? "transparent" : row.modelData.type === "workspaces" ? root.col.alt : root.col.inkGhost
                x: name.width + (root.horizontal ? row.modelData.x : row.modelData.y) / row.full * (row.width - name.width - px.width)
                width: Math.max(1, row.len / row.full * (row.width - name.width - px.width))
                height: name.implicitHeight
            }
            BText {
                id: px
                anchors.right: parent.right
                width: name.width
                horizontalAlignment: Text.AlignRight
                role: "mono"; size: "code"; weight: "regular"
                color: root.col ? root.col.inkMuted : "transparent"
                text: `${Math.round(row.len)} px`
            }
        }
    }
}
