import QtQuick
import "layout.mjs" as C

Contract {
    name: "layout"
    required property var input // LayoutModel.value
    required property var cfg   // config.layout
    out: C.derive(input, cfg)
}
