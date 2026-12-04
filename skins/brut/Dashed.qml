import QtQuick

// A dashed edge (CSS's `1px dashed`): four tiles of a bars pattern (and its -v copy) along the
// item's sides. `pattern` names the horizontal tile; `thickness` is a token-given width.
Item {
    id: root
    property string pattern: "emptyDash"
    property real thickness: Tokens.ok ? Tokens.t.border.row : 0
    Tile { pattern: root.pattern; anchors { left: parent.left; right: parent.right; top: parent.top } height: root.thickness }
    Tile { pattern: root.pattern; anchors { left: parent.left; right: parent.right; bottom: parent.bottom } height: root.thickness }
    Tile { pattern: `${root.pattern}-v`; anchors { top: parent.top; bottom: parent.bottom; left: parent.left } width: root.thickness }
    Tile { pattern: `${root.pattern}-v`; anchors { top: parent.top; bottom: parent.bottom; right: parent.right } width: root.thickness }
}
