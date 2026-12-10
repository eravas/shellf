pragma ComponentBehavior: Bound

import QtQuick
import "ui"
import Quickshell
import Quickshell.Wayland

// One-shot magic flood over the Rofi window that just accepted an entry, triggered by Rofi's
// wrapper (dotfiles' invoke.sh). Rofi stays decoupled: it tells where its box was
// (`shellf ipc call shellf invokeFlashAt "<x> <y> <w> <h> <radius> <surface w> <surface h>"`),
// since its height follows the number of matches. Without a box (`invokeFlash`) the flood is a
// centred 450 x 310. Zero overhead at rest.
Scope {
    id: root
    property bool active: false
    property var screen: null
    property var box: null   // { x, y, width, height, radius, surfaceWidth, surfaceHeight } or null

    function trigger(b) {
        active = false;
        box = b ?? null;
        active = true;
    }
    // Seven non-negative numbers, a size and a surface that aren't empty; else null.
    function parse(text) {
        const v = String(text).trim().split(/\s+/).map(Number);
        if (v.length !== 7 || v.some(n => !Number.isFinite(n) || n < 0) || v[2] < 1 || v[3] < 1 || v[5] < 1 || v[6] < 1) return null;
        return { x: v[0], y: v[1], width: v[2], height: v[3], radius: v[4], surfaceWidth: v[5], surfaceHeight: v[6] };
    }

    function snapshot() {
        return { active, box };
    }

    LazyLoader {
        active: root.active
        PanelWindow {
            id: win
            screen: root.screen
            // Anchored and zoned as Rofi's own surface is (all edges, inside the bar's reserve),
            // so its coordinates are ours.
            anchors { left: true; right: true; top: true; bottom: true }
            exclusionMode: ExclusionMode.Normal
            exclusiveZone: 0
            color: "transparent"
            mask: Region {}   // clicks go through
            WlrLayershell.namespace: "shellf-invoke-flash"
            WlrLayershell.layer: WlrLayer.Overlay
            WlrLayershell.keyboardFocus: WlrKeyboardFocus.None

            readonly property var tk: Tokens.ok ? Tokens.t : null
            readonly property var col: tk ? tk.color : null
            // Surface units to ours (1 unless Rofi draws in output pixels on a scaled output).
            readonly property real k: root.box ? width / root.box.surfaceWidth : 1

            Item {
                id: frame
                readonly property real radius: root.box ? root.box.radius * win.k : 0
                width: root.box ? root.box.width * win.k : 450
                height: root.box ? root.box.height * win.k : 310
                x: root.box ? root.box.x * win.k : Math.round((win.width - width) / 2)
                y: root.box ? root.box.y * win.k : Math.round((win.height - height) / 2)

                Rectangle {
                    id: flood
                    property real grown: 0   // 0: the prompt row; 1: the whole box
                    readonly property real rowTop: Math.min(56, frame.height / 4)
                    readonly property real rowHeight: Math.min(40, frame.height / 4)
                    width: frame.width
                    y: rowTop * (1 - grown)
                    height: rowHeight + (frame.height - rowHeight) * grown
                    // The box's corners, as far as the flood has reached into them.
                    topLeftRadius: Math.max(0, frame.radius - y)
                    topRightRadius: topLeftRadius
                    bottomLeftRadius: Math.max(0, frame.radius - (frame.height - y - height))
                    bottomRightRadius: bottomLeftRadius
                    color: win.col ? win.col.magic : "transparent"
                    opacity: 0.34
                }

                SequentialAnimation {
                    running: win.width > 1   // once the compositor has sized the surface
                    // 1. Translucent magic flood across the full Invoke frame
                    ParallelAnimation {
                        NumberAnimation { target: flood; property: "grown"; to: 1; duration: 180; easing.type: Easing.OutCubic }
                        NumberAnimation { target: flood; property: "opacity"; to: 0.38; duration: 180 }
                    }
                    // 2. Micro-beat pause once fully flooded
                    PauseAnimation { duration: 42 }
                    // 3. Snap completely opaque right before dismiss
                    NumberAnimation { target: flood; property: "opacity"; to: 1.0; duration: 18 }
                    PauseAnimation { duration: 60 }
                    // 4. Vanish immediately as invoked action triggers
                    NumberAnimation { target: flood; property: "opacity"; to: 0.0; duration: 60; easing.type: Easing.InQuad }
                    ScriptAction { script: root.active = false }
                }
            }
        }
    }
}
