import QtQuick
import "brightness.mjs" as C
import "level.mjs" as V

Contract {
    name: "brightness"
    required property var input // BrightnessModel.value
    required property var cfg   // config.brightness
    out: C.derive(input, cfg)

    // `set {percent}` is checked by level.mjs (an integer within setMin..setMax); the rest
    // exactly, as everywhere. IPC invoke comes through here too.
    validateFn: (o, id, arg) => V.validate(name, o, id, arg)
}
