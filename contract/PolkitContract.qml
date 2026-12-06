import QtQuick
import "polkit.mjs" as C

// invoke() uses polkit's own validate(): submit carries the typed response, which must
// never reach a log line (the generic refusal message prints the argument).
Contract {
    name: "polkit"
    required property var input   // PolkitModel.value
    out: C.derive(input)
    validateFn: C.validate
}
