import QtQuick
import "launcher.mjs" as C

// invoke() uses the launcher's validate(): `query` takes free text; the rest is exact.
Contract {
    name: "launcher"
    required property var input // LauncherModel.value
    out: C.derive(input)

    function invoke(id, arg) {
        const why = C.validate(out, id, arg) || (handler ? handler.act(id, arg ?? {}) : "launcher has no handler");
        if (why) console.warn(`shellf: launcher ${id}: ${why}`);
        return why === "";
    }
}
