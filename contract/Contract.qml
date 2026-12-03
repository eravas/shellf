import QtQuick

// A component's contract: what any presentation may read. Plain values only.
QtObject {
    required property string name
    // Set by each component file to its derive() result.
    property var out: ({ state: "loading", level: "normal", label: "…", detail: { error: "" }, actions: [] })

    readonly property string state: out.state
    readonly property string level: out.level
    readonly property string label: out.label
    readonly property var detail: out.detail
    readonly property var actions: out.actions

    // Stage 1: no component has actions, so every call is refused and logged.
    function invoke(id, arg) {
        console.warn(`shellf: ${name} has no action "${id}"`);
        return false;
    }

    function snapshot() {
        return { name, state, level, label, detail, actions };
    }
}
