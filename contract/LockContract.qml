import QtQuick
import "lock.mjs" as C

// invoke() uses lock's validate(): submit takes the password (never echoed); the rest exact.
// There is no unlock action at all.
Contract {
    name: "lock"
    required property var input // LockModel.value
    out: C.derive(input)

    function invoke(id, arg) {
        const why = C.validate(out, id, arg) || (handler ? handler.act(id, arg ?? {}) : "lock has no handler");
        if (why) console.warn(`shellf: lock ${id}: ${why}`);
        return why === "";
    }
}
