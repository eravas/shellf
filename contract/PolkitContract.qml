import QtQuick
import "polkit.mjs" as C

// invoke() uses polkit's own validate(): submit carries the typed response, which must
// never reach a log line (the generic refusal message prints the argument).
Contract {
    name: "polkit"
    required property var input   // PolkitModel.value
    out: C.derive(input)

    function invoke(id, arg) {
        const why = C.validate(out, id, arg) || handler.act(id, arg ?? {});
        if (why) console.warn(`shellf: polkit ${id}: ${why}`);
        return why === "";
    }
}
