import QtQuick
import "network.mjs" as C

Contract {
    name: "network"
    required property var input // NetworkModel.value
    out: C.derive(input)
}
