import QtQuick
import "launcher.mjs" as C

Contract {
    name: "launcher"
    required property var input // LauncherModel.value
    out: C.derive(input)
}
