import QtQuick
import "battery.mjs" as C

Contract {
    name: "battery"
    required property var input // BatteryModel.value
    required property var cfg   // config.battery
    out: C.derive(input, cfg)
}
