import QtQuick

// scene-stub's background: a flat colour, and a marker that slides one step per workspace
// change on this screen, in the hook's direction (clockwise: right; counterclockwise: left),
// then stops. options.animate (the scene-stub-animating variant only): the first workspace
// change also starts an animation that never stops (a transition that forgets to end), so
// the motion-policy test has a skin it must fail. Quiet until then, like the real bug.
Rectangle {
    id: root
    required property var screen
    required property var barState
    required property var transitions
    property var skin: null
    property var options: ({})
    color: "#1d2b3a"

    property int pos: 0
    property bool leak: false
    Rectangle {
        id: marker
        width: 60
        height: 60
        y: root.height / 2 - 30
        x: root.width / 2 - 30 + root.pos * 80
        color: "#e0a040"
        Behavior on x { NumberAnimation { duration: 300 } }
    }
    Connections {
        target: root.transitions
        function onWorkspaceChanged(output, fromSlot, toSlot, direction) {
            if (!root.screen || output !== root.screen.name) return;
            root.pos += direction === "clockwise" ? 1 : direction === "counterclockwise" ? -1 : 0;
            if (root.options.animate === true) root.leak = true;
        }
    }
    Rectangle {
        width: 20
        height: 20
        color: "#40a0e0"
        visible: root.leak
        NumberAnimation on y { from: 0; to: 200; duration: 1000; running: root.leak; loops: Animation.Infinite }   // rest-ok: the failing fixture of the motion test (scene-stub-animating)
    }
}
