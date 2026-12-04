import QtQuick

// Doesn't compile (tests/skins/window-broken, Stage 10d): the window that names it falls back
// to plain's view; the rest of the skin stays.
Item {
    property int x: "not an int" +
}
