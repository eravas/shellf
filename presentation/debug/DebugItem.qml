import QtQuick

// Generic debug view of any Contract: the label, then the state, with a level marker.
// Plain text on purpose; no styling decisions live here. Sizes are for legibility only:
// readable at arm's length on a 1366×768 laptop panel with the default 56 px bar.
Column {
    id: root
    required property var contract

    readonly property string marker: ({ normal: "", notice: "*", warning: "!", critical: "!!" })[contract.level] ?? "?"

    Text {
        width: root.width
        horizontalAlignment: Text.AlignHCenter
        text: root.marker + root.contract.label
        font.pixelSize: 16
        font.bold: true
        wrapMode: Text.WrapAnywhere
        maximumLineCount: 3
        elide: Text.ElideRight
    }
    Text {
        width: root.width
        horizontalAlignment: Text.AlignHCenter
        text: root.contract.state
        font.pixelSize: 11
        wrapMode: Text.WrapAnywhere
        maximumLineCount: 2
        opacity: 0.7
    }
}
