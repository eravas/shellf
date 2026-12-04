import QtQuick

// A module plate: 10 px corners, the plate border, an optional cargo strip on top (not in
// compact), and the content below it (`default` children go into its body item). Height follows
// the content: strip + the body's implicitHeight.
Rectangle {
    id: root
    property bool compact: false
    property var code: null                         // codes.<module>, or null for no strip
    property color stripColor: Tokens.ok ? Tokens.t.color.strip : "transparent"
    property color stripInk: Tokens.ok ? Tokens.t.color.stripInk : "transparent"
    property color stripIdx: Tokens.ok ? Tokens.t.color.stripIdx : "transparent"
    property string barcode: "barcode"
    default property alias content: bodyItem.data
    readonly property bool hasStrip: code !== null && !compact
    readonly property real bw: Tokens.ok ? Tokens.t.border.plate : 0

    color: Tokens.ok ? Tokens.t.color.plate : "transparent"
    radius: Tokens.ok ? Tokens.t.radius.plate : 0
    border.width: bw
    border.color: Tokens.ok ? Tokens.t.color.plateBorder : "transparent"
    implicitHeight: (hasStrip ? strip.implicitHeight : 0) + bodyItem.implicitHeight + bw + bw

    CargoStrip {
        id: strip
        visible: root.hasStrip
        anchors { left: parent.left; right: parent.right; top: parent.top; margins: root.bw }
        code: root.code ?? ["", ""]
        color: root.stripColor
        ink: root.stripInk
        idx: root.stripIdx
        barcode: root.barcode
        cornerRadius: root.radius - root.bw
    }
    Item {
        id: bodyItem
        anchors { left: parent.left; right: parent.right; top: root.hasStrip ? strip.bottom : parent.top; margins: root.bw; topMargin: root.hasStrip ? 0 : root.bw }
        implicitHeight: childrenRect.height
        height: implicitHeight
    }
}
