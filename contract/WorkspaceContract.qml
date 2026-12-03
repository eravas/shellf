import QtQuick
import "workspace.mjs" as C

// One instance per bar: it describes the workspace shown on `output`.
Contract {
    name: "workspace"
    required property var input   // Compositor.value
    required property var cfg     // config.workspaces
    required property string output
    out: C.derive(input, cfg, output)
}
