import QtQuick
import "clock.mjs" as C

Contract {
    name: "clock"
    required property var input // ClockModel.value
    required property var cfg   // config.clock
    out: C.derive(input, cfg)
}
