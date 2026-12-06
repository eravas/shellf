import QtQuick
import Quickshell
import Quickshell.Hyprland
import "../lib"
import "../normalize.mjs" as N

// Workspace state from Hyprland IPC. Loaded only after the socket probe answered (or forced).
Scope {
    id: root
    required property int readyMs

    // Switching: the owner ran `hyprctl dispatch 'hl.dsp.focus({ workspace = 3 })'` on
    // Hyprland 0.57.2 (Lua config) and landed on a new empty workspace (3 didn't exist yet;
    // Hyprland creates it). Hyprland.dispatch() sends the same `dispatch <str>` request.
    // Legacy (non-Lua) configs get `workspace N`. `slot` is an integer 1..count, checked by
    // the contract, so nothing else can reach the dispatch string. Hyprland returns no
    // error through Quickshell; a switch that didn't happen shows as an unchanged slot.
    // *Known gap:* a workspace that doesn't exist yet is created on the focused monitor,
    // which with two monitors may not be the bar that was clicked.
    readonly property bool canActivate: true
    readonly property string activateNote: ""
    function activate(output, slot) {
        if (!ready) return "Hyprland isn't ready";
        Hyprland.dispatch(Hyprland.usingLua ? `hl.dsp.focus({ workspace = ${slot} })` : `workspace ${slot}`);
        return "";
    }

    Deadline {
        id: deadline
        ms: root.readyMs
        Component.onCompleted: arm()
    }

    // focusedMonitor is null until Quickshell's first IPC round trip.
    readonly property bool ready: Hyprland.focusedMonitor !== null
    onReadyChanged: if (ready) deadline.stop()

    readonly property var value: {
        if (!ready) {
            if (deadline.expired) {
                return { status: "error", kind: "hyprland", focusedOutput: null, workspaces: [],
                    error: `Hyprland did not become ready within ${deadline.ms} ms` };
            }
            return { status: "loading", kind: "hyprland", focusedOutput: null, workspaces: [], error: "" };
        }
        return {
            status: "ready", kind: "hyprland", error: "",
            canActivate: root.canActivate, activateNote: root.activateNote,
            focusedOutput: Hyprland.focusedMonitor.name,
            workspaces: Hyprland.workspaces.values.map(w => ({
                key: String(w.id),
                index: N.hyprWorkspaceIndex(w.id),
                name: w.name,
                output: w.monitor ? w.monitor.name : "",
                active: w.active,
                focused: w.focused,
                urgent: w.urgent,
            })),
        };
    }
}
