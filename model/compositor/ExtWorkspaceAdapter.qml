import QtQuick
import Quickshell
import Quickshell.WindowManager
import "../lib"
import "../normalize.mjs" as N

// Workspace state from ext-workspace-v1 (MangoWC, Sway) via Quickshell.WindowManager.
Scope {
    id: root
    required property int readyMs
    required property var names

    // Hyprland also offers ext-workspace, with canActivate false; Sway and MangoWC allow it.
    readonly property bool canActivate: Array.from(WindowManager.windowsets).some(s => s.canActivate)
    readonly property string activateNote: canActivate ? "" : "the compositor refuses ext-workspace activation"

    // Switch `output` to the workspace with index `slot`. Only one that exists can be
    // activated, and it must be in this output's group (MangoWC tags are per output).
    function activate(output, slot) {
        for (const s of Array.from(WindowManager.windowsets)) {
            if (!s.shouldDisplay || N.extWorkspaceIndex(s.name, Array.from(s.coordinates), root.names) !== slot) continue;
            const screens = s.projection ? Array.from(s.projection.screens) : [];
            if (!screens.some(x => x.name === output)) continue;
            if (!s.canActivate) return `workspace ${slot} can't be activated`;
            s.activate();
            return "";
        }
        return `no workspace ${slot} on ${output}`;
    }

    Deadline {
        id: deadline
        ms: root.readyMs
        Component.onCompleted: arm()
    }
    readonly property int setCount: Array.from(WindowManager.windowsets).length
    onSetCountChanged: if (setCount > 0) deadline.stop()

    readonly property var value: {
        const sets = Array.from(WindowManager.windowsets);
        if (sets.length === 0) {
            if (deadline.expired) {
                return { status: "error", kind: "ext-workspace", focusedOutput: null, workspaces: [],
                    error: `ext-workspace listed no workspaces within ${deadline.ms} ms` };
            }
            return { status: "loading", kind: "ext-workspace", focusedOutput: null, workspaces: [], error: "" };
        }
        const out = [];
        for (const s of sets) {
            if (!s.shouldDisplay) continue;
            const index = N.extWorkspaceIndex(s.name, Array.from(s.coordinates), root.names);
            const screens = s.projection ? Array.from(s.projection.screens) : [];
            // A workspace group can span several outputs; list it once per output.
            for (const screen of screens) {
                out.push({ key: `${s.id || s.name}@${screen.name}`, index, name: s.name, output: screen.name,
                    active: s.active, focused: false, urgent: s.urgent });
            }
        }
        // ext-workspace has no notion of output focus.
        return { status: "ready", kind: "ext-workspace", focusedOutput: null, workspaces: out, error: "",
            canActivate: root.canActivate, activateNote: root.activateNote };
    }
}
