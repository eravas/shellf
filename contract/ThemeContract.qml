import QtQuick
import "theme.mjs" as T

Contract {
    required property var input
    name: "theme"
    out: T.derive(input)
}
