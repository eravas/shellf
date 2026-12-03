import QtQuick
import Quickshell
import Quickshell.Hyprland
import "../lib"
import "../normalize.mjs" as N

// Workspace state from Hyprland IPC. Loaded only after the socket probe answered (or forced).
Scope {
    id: root
    required property int readyMs

    // Off until the owner has run the Lua-mode dispatch once by hand (validation, Tier B).
    readonly property bool canActivate: false
    readonly property string activateNote: "Hyprland switching waits for the Lua dispatch check"
    function activate(output, slot) { return activateNote; }

    Deadline {
        id: deadline
        ms: root.readyMs
        Component.onCompleted: arm()
    }

    // focusedMonitor is null until Quickshell's first IPC round trip.
    readonly property bool ready: Hyprland.focusedMonitor !== null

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
