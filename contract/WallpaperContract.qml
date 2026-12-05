import QtQuick
import "wallpaper.mjs" as C

Contract {
    name: "wallpaper"
    required property var input // WallpaperModel.value
    out: C.derive(input)
}
