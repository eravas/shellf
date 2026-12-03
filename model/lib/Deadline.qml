import QtQuick

// One single-shot bounded wait. `expired` turns true once, `ms` after arm().
// It never repeats, so nothing runs at rest.
Timer {
    property int ms: 8000
    property bool expired: false

    interval: ms
    repeat: false
    onTriggered: expired = true

    function arm() {
        expired = false;
        restart();
    }
}
