import QtQuick
import Quickshell
import "lib"

// The configured launcher (apps.launcher, default fuzzel), run detached on request.
Scope {
    id: root
    required property var argv
    required property int processMs
    readonly property var value: ({ status: tool.status, name: tool.name })
    function act(id, arg) { return id === "open" ? tool.launch([]) : `unknown launcher action ${id}`; }
    Tool {
        id: tool
        argv: root.argv
        ms: root.processMs
    }
}
