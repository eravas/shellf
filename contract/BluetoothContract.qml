import QtQuick
import "bluetooth.mjs" as C

Contract {
    name: "bluetooth"
    required property var input // BluetoothModel.value
    out: C.derive(input)
}
