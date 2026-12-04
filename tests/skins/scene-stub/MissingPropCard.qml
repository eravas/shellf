import QtQuick

// Compiles, but can't be created: it requires a property no host gives (tests/skins/
// window-broken, Stage 10d). The host falls back to plain's card at run time.
Rectangle {
    required property var notification
    required property var ui
    property var skin: null
    required property var nothingGivesThis
    implicitHeight: 40
    color: "red"
}
