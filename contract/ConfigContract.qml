import QtQuick
import "config.mjs" as C

Contract {
    name: "config"
    required property var input // Config.status
    out: C.derive(input)
}
