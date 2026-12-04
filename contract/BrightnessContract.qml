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
    function invoke(id, arg) {
        const why = V.validate(name, out, id, arg) || (handler ? handler.act(id, arg ?? {}) : `${name} has no handler`);
        if (why) console.warn(`shellf: ${name} ${id}: ${why}`);
        return why === "";
    }
}
