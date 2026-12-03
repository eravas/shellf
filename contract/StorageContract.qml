import QtQuick
import "storage.mjs" as C

Contract {
    name: "storage"
    required property var input // StorageModel.value
    out: C.derive(input)
}
