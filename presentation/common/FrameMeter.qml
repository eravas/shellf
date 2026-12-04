pragma Singleton

import QtQuick
import Quickshell

// Counts frames rendered per shell window, for the idle test (a window at rest renders no
// frames: nothing animates at rest). Off unless SHELLF_FRAME_METER=1 (the test harness);
// when off no probe connects to anything. Each window holds a FrameProbe.
Singleton {
    readonly property bool enabled: Quickshell.env("SHELLF_FRAME_METER") === "1"
    property var frames: ({})
    property var recent: []          // the last 64 frames: [name, ms since epoch], for diagnosis
    function frame(name) {
        const m = Object.assign({}, frames);
        m[name] = (m[name] ?? 0) + 1;
        frames = m;
        recent = recent.concat([[name, Date.now()]]).slice(-64);
    }
}
