import QtQuick

// One figure of the system tile (CPU, MEM, DSK): code and percentage, at a fixed width so a
// changing number moves nothing. `open` (0–1) uncovers it while the tile expands.
Item {
    id: root
    property string code: ""
    property var percent: null
    property string edge: "left"
    property bool compact: false
    readonly property bool horizontal: edge === "top" || edge === "bottom"
    readonly property var tk: Tokens.ok ? Tokens.t : null
    readonly property var sp: tk ? tk.space.row : null
    readonly property real padX: sp ? Tokens.pick(sp.horizontalPadX, compact) : 0
    readonly property real fullLength: !sp ? 0
        : horizontal ? Math.ceil(padX + label.implicitWidth + sp.leadGap + widest.implicitWidth + padX)
        : sp.height.expanded
    clip: true

    BText { id: widest; visible: false; size: value.size; spacing: "rowValue"; text: root.tk ? `100${root.tk.codes.words.percent}` : "" }
    BText {
        id: label
        x: root.horizontal ? root.padX : root.sp ? Tokens.pick(root.sp.padLeft, root.compact) : 0
        y: root.horizontal ? (root.height - height) / 2 : (root.fullLength - height) / 2   // token-lint: allow (centred)
        role: "mono"; size: "rowState"; weight: "bold"
        color: root.tk ? root.tk.color.ink : "transparent"
        text: root.code
    }
    BText {
        id: value
        x: root.horizontal ? label.x + label.width + (root.sp ? root.sp.leadGap : 0)
            : root.width - width - (root.sp ? Tokens.pick(root.sp.padRight, root.compact) : 0)
        y: root.horizontal ? (root.height - height) / 2 : (root.fullLength - height) / 2   // token-lint: allow (centred)
        size: root.compact ? "rowValueCompact" : "rowValue"; spacing: "rowValue"
        color: root.tk ? root.tk.color.ink : "transparent"
        text: typeof root.percent === "number" && root.tk ? `${root.percent}${root.tk.codes.words.percent}` : "–"
    }
}
