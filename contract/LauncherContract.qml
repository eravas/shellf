import QtQuick
import "launcher.mjs" as C

// invoke() uses the launcher's validate(): `query` takes free text; the rest is exact.
Contract {
    name: "launcher"
    required property var input // LauncherModel.value
    out: C.derive(input)
    validateFn: C.validate
}
