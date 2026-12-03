import QtQuick
import "power.mjs" as C

// Session actions. Destructive ones go through a confirm step held by the model.
Contract {
    name: "power"
    required property var input // PowerModel.value
    out: C.derive(input)
}
