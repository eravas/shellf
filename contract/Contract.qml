import QtQuick
import "shape.mjs" as S

// A component's contract: what any presentation may read. Plain values only.
QtObject {
    required property string name
    // The model that carries out actions: act(id, arg) → "" or an error. Null = no actions.
    property var handler: null
    property var validateFn: null
    property var invokeHandler: null
    // Set by each component file to its derive() result.
    property var out: ({ state: "loading", level: "normal", label: "…", detail: { error: "" }, actions: [] })

    readonly property string state: out.state
    readonly property string level: out.level
    readonly property string label: out.label
    readonly property var detail: out.detail
    readonly property var actions: out.actions

    // The one way a presentation acts. The call must match a listed, enabled action (pure
    // check, tested in node); only then does the model see it. Returns true if accepted.
    // A failure after acceptance (a command that fails) shows up in the contract itself.
    function invoke(id, arg) {
        const why = (validateFn ? validateFn(out, id, arg) : S.validate(name, out, id, arg))
            || (invokeHandler ? invokeHandler(id, arg ?? {}) : handler ? handler.act(id, arg ?? {}) : `${name} has no handler`);
        if (why) console.warn(`shellf: ${name} ${id}: ${why}`);
        return why === "";
    }

    function snapshot() {
        return { name, state, level, label, detail, actions };
    }
}
