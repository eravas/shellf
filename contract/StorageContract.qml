import QtQuick
import "storage.mjs" as C

// invoke() uses storage's validate(): unlockSubmit takes the passphrase (never echoed in a
// warning); the rest is exact.
Contract {
    name: "storage"
    required property var input // StorageModel.value
    out: C.derive(input)

    function invoke(id, arg) {
        const why = C.validate(out, id, arg) || (handler ? handler.act(id, arg ?? {}) : "storage has no handler");
        if (why) console.warn(`shellf: storage ${id}: ${why}`);
        return why === "";
    }
}
