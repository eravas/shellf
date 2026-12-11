import QtQuick

// The line through a muted row's code (VOL, MIC): accent and a little wider than the text, over
// `over` (a sibling or the parent), so it keeps full strength when the text is dimmed.
Rectangle {
    property Item over: null
    readonly property real lap: Tokens.ok ? Tokens.t.border.bar : 0
    x: (over && over !== parent ? over.x : 0) - lap
    y: over ? Math.round((over !== parent ? over.y : 0) + (over.height - height) / 2) : 0   // token-lint: allow (centred)
    width: over ? over.width + lap + lap : 0
    height: lap
    color: Tokens.ok ? Tokens.t.color.accent : "transparent"
}
