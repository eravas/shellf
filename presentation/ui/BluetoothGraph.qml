pragma ComponentBehavior: Bound

import QtQuick
import "bluetoothGraph.mjs" as BG

// Topological Binding Node Graph for Bluetooth (Familiars) popover & Codex Liber II.
// Distinct from Network's Astrolabe: orthogonal ledger edges, HOST hub, 5-tick battery bars.
Item {
    id: root

    property var contract: null
    property var devices: []
    property real graphHeight: 204   // token-lint: allow (compact node graph height)

    implicitWidth: 256   // token-lint: allow (default popover width)
    implicitHeight: graphHeight

    readonly property var tk: Tokens.ok ? Tokens.t : null
    readonly property var col: tk ? tk.color : null
    readonly property var visibleDevices: BG.visibleDevices(devices)

    onVisibleDevicesChanged: edgesCanvas.requestPaint()
    onWidthChanged: edgesCanvas.requestPaint()
    onHeightChanged: edgesCanvas.requestPaint()
    onColChanged: edgesCanvas.requestPaint()

    Rectangle {
        anchors.fill: parent
        color: root.col ? root.col.ground : "transparent"
        border.width: root.tk ? root.tk.border.hairline : 1
        border.color: root.col ? root.col.line : "transparent"
        radius: root.tk ? root.tk.radius.small : 0

        Canvas {
            id: edgesCanvas
            anchors.fill: parent
            onPaint: {
                if (!root.col || !root.tk) return;
                BG.paintEdges(
                    getContext("2d"), width, height, root.col,
                    Tokens.alpha(root.col.ink, root.tk.opacity.dither),
                    root.visibleDevices
                );
            }
        }

        Rectangle {
            anchors.centerIn: parent
            width: 72   // token-lint: allow (central host hub width)
            height: 32   // token-lint: allow (central host hub height)
            radius: root.tk ? root.tk.radius.small : 0
            color: root.col ? root.col.well : "transparent"
            border.width: root.tk ? root.tk.border.plate : 1
            border.color: root.col ? root.col.info : "transparent"

            Column {
                anchors.centerIn: parent
                BText {
                    anchors.horizontalCenter: parent.horizontalCenter
                    role: "mono"; size: "code"; weight: "bold"
                    color: root.col ? root.col.wellInk : "transparent"
                    text: "ᛒ HOST"
                }
                BText {
                    anchors.horizontalCenter: parent.horizontalCenter
                    role: "mono"; size: "micro"
                    color: root.col ? root.col.info : "transparent"
                    text: "BlueZ"
                }
            }
        }

        Repeater {
            model: root.visibleDevices
            Rectangle {
                id: card
                required property var modelData
                required property int index
                readonly property var p: BG.slotPos(index, root.visibleDevices.length, root.width, root.height)
                readonly property bool bound: !!modelData.connected
                readonly property int batPct: typeof modelData.battery === "number" ? modelData.battery : -1
                readonly property int ticks: BG.batTicks(batPct)

                x: p.x - width / 2   // token-lint: allow (center card on graph slot)
                y: p.y - height / 2   // token-lint: allow (center card on graph slot)
                width: 94   // token-lint: allow (device node width)
                height: 40   // token-lint: allow (device node height)
                radius: root.tk ? root.tk.radius.small : 0
                color: root.col ? root.col.surface : "transparent"
                border.width: bound ? (root.tk ? root.tk.border.plate : 1) : (root.tk ? root.tk.border.hairline : 1)
                border.color: root.col ? (bound ? root.col.ok : root.col.frame) : "transparent"

                Rectangle {
                    anchors.left: parent.left
                    anchors.top: parent.top
                    anchors.bottom: parent.bottom
                    width: 3   // token-lint: allow (left status rule)
                    color: root.col ? (card.bound ? root.col.ok : root.col.inkGhost) : "transparent"
                }

                Column {
                    anchors.fill: parent
                    anchors.leftMargin: 7   // token-lint: allow (clear left rule)
                    anchors.rightMargin: 5   // token-lint: allow (card inset)
                    anchors.topMargin: 4   // token-lint: allow (card inset)
                    spacing: 2   // token-lint: allow (compact card spacing)

                    BText {
                        width: parent.width
                        elide: Text.ElideRight
                        role: "mono"; size: "code"; weight: "bold"
                        color: root.col ? root.col.ink : "transparent"
                        text: card.modelData.name ?? ""
                    }
                    Row {
                        spacing: 2   // token-lint: allow (battery tick spacing)
                        visible: card.batPct >= 0
                        Repeater {
                            model: 5   // token-lint: allow (5-tick battery mini-gauge)
                            Rectangle {
                                required property int index
                                width: 3   // token-lint: allow (mini-tick width)
                                height: 6   // token-lint: allow (mini-tick height)
                                color: root.col ? (index < card.ticks ? (card.bound ? root.col.ok : root.col.inkMuted) : root.col.line) : "transparent"
                            }
                        }
                        BText {
                            role: "mono"; size: "micro"
                            color: root.col ? (card.bound ? root.col.ok : root.col.inkMuted) : "transparent"
                            text: " " + card.batPct + "%"
                        }
                    }
                    BText {
                        visible: card.batPct < 0
                        role: "mono"; size: "micro"
                        color: root.col ? (card.bound ? root.col.ok : root.col.inkMuted) : "transparent"
                        text: card.bound ? "BOUND" : "PAIRED"
                    }
                }

                MouseArea {
                    anchors.fill: parent
                    cursorShape: Qt.PointingHandCursor
                    onClicked: {
                        if (!root.contract) return;
                        root.contract.invoke(card.bound ? "disconnect" : "connect", { address: card.modelData.address });
                    }
                }
            }
        }
    }
}
