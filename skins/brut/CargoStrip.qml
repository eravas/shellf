import QtQuick

// The stencil index strip on a plate's top edge: orange index, three-letter code, mini barcode.
// Follows its plate's top corners (radius.plate). Hidden in compact by the plate.
Rectangle {
    id: root
    property bool compact: false
    property var code: ["", ""]                    // codes.<module>: [index, code]
    property color ink: Tokens.ok ? Tokens.t.color.stripInk : "transparent"
    property color idx: Tokens.ok ? Tokens.t.color.stripIdx : "transparent"
    property string barcode: "barcode"
    property real cornerRadius: Tokens.ok ? Tokens.t.radius.plate : 0
    implicitHeight: Tokens.ok ? Tokens.t.space.strip.height : 0
    color: Tokens.ok ? Tokens.t.color.strip : "transparent"
    topLeftRadius: cornerRadius
    topRightRadius: cornerRadius

    Row {
        anchors { left: parent.left; leftMargin: Tokens.ok ? Tokens.t.space.strip.padX : 0; verticalCenter: parent.verticalCenter }
        spacing: Tokens.ok ? Tokens.t.space.strip.padX : 0
        BText { role: "mono"; size: "strip"; spacing: "strip"; color: root.idx; text: root.code[0] }
        BText { role: "mono"; size: "strip"; spacing: "strip"; color: root.ink; text: root.code[1] }
    }
    Tile {
        visible: !root.compact
        pattern: root.barcode
        anchors { right: parent.right; rightMargin: Tokens.ok ? Tokens.t.space.strip.padX : 0; verticalCenter: parent.verticalCenter }
        width: Tokens.ok ? Tokens.t.space.strip.barcodeWidth : 0
        height: Tokens.ok ? Tokens.t.space.strip.barcodeHeight : 0
        opacity: Tokens.ok ? Tokens.t.space.strip.barcodeOpacity : 0
    }
}
