pragma ComponentBehavior: Bound

import QtQuick

// Shared clock monolith plate used by Lock.qml and Greeter.qml.
Plate {
    id: root
    required property string timeText
    required property string dateText

    readonly property var tk: Tokens.ok ? Tokens.t : null
    readonly property var sp: tk ? tk.space.lock : null
    readonly property var c: tk ? tk.color : null

    fill: "inverted"
    stripIndex: tk && tk.codes.strip && tk.codes.strip.clock ? tk.codes.strip.clock[0] : ""
    stripTag: tk && tk.codes.strip && tk.codes.strip.clock ? tk.codes.strip.clock[1] : ""
    pattern: tk ? tk.decor.clockPattern : "none"
    patternColor: c ? c.accent : "transparent"

    Column {
        width: parent.width
        topPadding: root.sp ? root.sp.pad : 0
        bottomPadding: topPadding
        leftPadding: topPadding
        rightPadding: topPadding
        spacing: root.sp ? root.sp.gap : 0

        BText {
            anchors.horizontalCenter: parent.horizontalCenter
            role: "display"; size: "lockTime"; weight: "regular"
            lineHeightToken: "clockTime"
            color: root.c ? root.c.wellInk : "transparent"
            text: root.timeText
        }
        Rectangle {
            width: parent.width - parent.leftPadding - parent.rightPadding
            height: root.tk ? root.tk.border.divider : 0
            color: root.c ? Tokens.alpha(root.c.wellInk, "tint") : "transparent"
        }
        BText {
            anchors.horizontalCenter: parent.horizontalCenter
            role: "mono"; size: "lockDate"; weight: "semibold"; spacing: "clockDate"
            color: root.c ? root.c.accent : "transparent"
            text: root.dateText
        }
    }
}
