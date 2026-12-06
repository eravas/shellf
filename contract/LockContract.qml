import QtQuick
import "lock.mjs" as C

// invoke() uses lock's validate(): submit takes the password (never echoed); the rest exact.
// There is no unlock action at all.
Contract {
    name: "lock"
    required property var input // LockModel.value
    out: C.derive(input)
    validateFn: C.validate
}
