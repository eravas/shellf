import QtQuick

// scene-stub's background: a flat colour, and a marker that slides one step per workspace
// change on this screen, in the hook's direction (clockwise: right; counterclockwise: left),
// then stops. options.animate (the scene-stub-animating variant only): the first workspace
// change also starts an animation that never stops (a transition that forgets to end), so
// the motion-policy test has a skin it must fail. Quiet until then, like the real bug.
// options.tick (scene-stub-ticking): a slow timer bound to something visible (below).
// options.light (scene-stub-inbar-light): a light ground, so the in-bar shadow shows in pixels.
Rectangle {
    id: root
    required property var screen
    required property var barState
    required property var transitions
    property var skin: null
    property var options: ({})
    color: options.light === true ? "#e8e8e4" : "#1d2b3a"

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
    // options.tick (the scene-stub-ticking variant only): a 1 s repeating timer bound to
    // something visible. Cheap in context switches (about 30 in 30 s, under the coarse bound),
    // but it repaints every second: the frame check must catch it.
    property bool blink: false
    Timer { interval: 1000; repeat: true; running: root.options.tick === true; onTriggered: root.blink = !root.blink }   // rest-ok: the failing fixture of the frame check (scene-stub-ticking)
    Rectangle {
        visible: root.options.tick === true
        x: 40
        y: 40
        width: 12
        height: 12
        color: root.blink ? "#ffffff" : "#000000"
    }
    Rectangle {
        width: 20
        height: 20
        color: "#40a0e0"
        visible: root.leak
        NumberAnimation on y { from: 0; to: 200; duration: 1000; running: root.leak; loops: Animation.Infinite }   // rest-ok: the failing fixture of the motion test (scene-stub-animating)
    }
}
