pragma ComponentBehavior: Bound

import QtQuick

// Debug view of the storage contract: one text object per removable volume, its kind and
// state in words (LUKS ones framed, "L🔒" locked / "L🔓" unlocked). Click: the storage
// popover. With no volumes, or on error, it is DebugItem (by URL; see TrayDebug).
Column {
    id: root
    required property var contract
    // Host → view (Bar.qml, the region protocol): set and kept current by the host.
    property bool compact: false
    property string edge: "left"
    required property var barWindow
    // The model re-derives on any UDisks2 change, even one that changes nothing here (an
    // ignored device): a new array with the same volumes made the Repeater rebuild every cell,
    // a repaint with nothing visible changed (Stage 10c's exemption; traced in 10d). The old
    // array is kept while the content is the same.
    readonly property var latest: contract.detail.volumes ?? []
    property var vols: []
    onLatestChanged: if (JSON.stringify(latest) !== JSON.stringify(vols)) vols = latest
    Component.onCompleted: vols = latest
    readonly property var short: ({ usb: "USB", sd: "SD", disk: "HDD", optical: "CD", other: "DEV" })
    spacing: 4

    readonly property bool hidden: root.contract.state === "off"
    visible: !hidden

    Loader {
        active: (root.vols.length === 0 && root.contract.state !== "off") || root.contract.state === "error"
        visible: active && item !== null
        width: root.width
        Component.onCompleted: setSource("DebugItem.qml", { contract: root.contract, width: root.width, bar: root.barWindow })
    }

    Repeater {
        model: root.vols

        Rectangle {
            id: cell
            required property var modelData
            readonly property var v: modelData
            width: root.width
            height: col.implicitHeight + 6
            color: "white"
            border.width: v.encrypted ? 2 : (v.error ? 2 : 0)
            border.color: v.error ? "#b06000" : "black"
            opacity: v.busy ? 0.5 : 1
            Column {
                id: col
                anchors.centerIn: parent
                Text {
                    anchors.horizontalCenter: parent.horizontalCenter
                    text: root.short[cell.v.kind] ?? "DEV"
                    font.pixelSize: 11
                    font.bold: true
                }
                Text {
                    anchors.horizontalCenter: parent.horizontalCenter
                    text: (cell.v.encrypted ? (cell.v.unlocked ? "L🔓" : "L🔒") : "")
                        + (cell.v.mountpoints.length ? "M" : "–")
                    font.pixelSize: 10
                }
            }
            MouseArea {
                anchors.fill: parent
                onClicked: root.barWindow.togglePopover(root.contract.name)
            }
        }
    }
}
