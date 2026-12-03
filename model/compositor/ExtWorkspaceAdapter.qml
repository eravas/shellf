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

    // Reported for later stages; nothing calls activate() in Stage 1.
    readonly property bool canActivate: Array.from(WindowManager.windowsets).some(s => s.canActivate)

    Deadline {
        id: deadline
        ms: root.readyMs
        Component.onCompleted: arm()
    }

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
        return { status: "ready", kind: "ext-workspace", focusedOutput: null, workspaces: out, error: "" };
    }
}
