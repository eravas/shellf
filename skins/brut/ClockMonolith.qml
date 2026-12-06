pragma ComponentBehavior: Bound

import QtQuick

// Shared brutalist clock monolith plate used by Lock.qml and Greeter.qml:
// cargo code strip, Germania One time, horizontal rule, mono date, and corner mark.
Plate {
    id: root
    required property string timeText
    required property string dateText

    readonly property var tk: Tokens.ok ? Tokens.t : null
    readonly property var sp: tk ? tk.space.lock : null
    readonly property var c: tk ? tk.color : null

    color: c ? c.clock : "transparent"
    stripColor: c ? c.clockStrip : "transparent"
    stripInk: c ? c.clockStripInk : "transparent"
    stripIdx: c ? c.clockStripIdx : "transparent"
    barcode: "barcodeClock"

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
            color: root.c ? root.c.clockInk : "transparent"
            text: root.timeText
        }
        Rectangle {
            width: parent.width - parent.leftPadding - parent.rightPadding
            height: root.tk ? root.tk.border.divider : 0
            color: root.c ? root.c.clockDivider : "transparent"
        }
        BText {
            anchors.horizontalCenter: parent.horizontalCenter
            role: "mono"; size: "lockDate"; weight: "semibold"; spacing: "clockDate"
            color: root.c ? root.c.clockAccent : "transparent"
            text: root.dateText
        }
    }

    Item {
        anchors {
            top: parent.top
            right: parent.right
            topMargin: root.sp ? root.sp.pad : 0
            rightMargin: root.sp ? root.sp.pad : 0
        }
        width: root.tk ? root.tk.space.clock.mark.expanded : 0
        height: width
        Rectangle {
            anchors { top: parent.top; left: parent.left; right: parent.right }
            height: root.tk ? root.tk.space.clock.markWidth : 0
            color: root.c ? root.c.clockAccent : "transparent"
        }
        Rectangle {
            anchors { top: parent.top; bottom: parent.bottom; right: parent.right }
            width: root.tk ? root.tk.space.clock.markWidth : 0
            color: root.c ? root.c.clockAccent : "transparent"
        }
    }
}
