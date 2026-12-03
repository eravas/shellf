import QtQuick

// Generic debug view of any Contract: the label, then the state, with a level marker.
// Plain text on purpose; no styling decisions live here.
Column {
    id: root
    required property var contract

    readonly property string marker: ({ normal: "", notice: "*", warning: "!", critical: "!!" })[contract.level] ?? "?"

    Text {
        width: root.width
        horizontalAlignment: Text.AlignHCenter
        text: root.marker + root.contract.label
        font.pixelSize: 12
        wrapMode: Text.WrapAnywhere
        maximumLineCount: 3
        elide: Text.ElideRight
    }
    Text {
        width: root.width
        horizontalAlignment: Text.AlignHCenter
        text: root.contract.state
        font.pixelSize: 8
        wrapMode: Text.WrapAnywhere
        maximumLineCount: 2
        opacity: 0.6
    }
}
