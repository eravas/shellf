import QtQuick
import "brightness.mjs" as C

Contract {
    name: "brightness"
    required property var input // BrightnessModel.value
    required property var cfg   // config.brightness
    out: C.derive(input, cfg)
}
