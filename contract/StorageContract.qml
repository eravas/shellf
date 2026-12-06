import QtQuick
import "storage.mjs" as C

// invoke() uses storage's validate(): unlockSubmit takes the passphrase (never echoed in a
// warning); the rest is exact.
Contract {
    name: "storage"
    required property var input // StorageModel.value
    out: C.derive(input)
    validateFn: C.validate
}
