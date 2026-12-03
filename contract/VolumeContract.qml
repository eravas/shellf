import QtQuick
import "volume.mjs" as C

Contract {
    name: "volume"
    required property var input // VolumeModel.value
    required property var cfg   // config.volume
    out: C.derive(input, cfg)
}
