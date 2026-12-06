import QtQuick
import "workspace.mjs" as C

// One instance per bar: it describes the workspace shown on `output`.
Contract {
    id: root
    name: "workspace"
    required property var input   // Compositor.value
    required property var cfg     // config.workspaces
    required property string output
    required property var target  // Compositor: activate(output, slot) → "" or an error
    out: C.derive(input, cfg, output)
    handler: QtObject {
        function act(id, arg) { return root.target ? root.target.activate(root.output, arg.slot) : "workspace has no target"; }
    }
}
