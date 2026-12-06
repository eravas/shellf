pragma ComponentBehavior: Bound

import QtQuick
import "skin.mjs" as S

// Plain view of the taskbar contract: open windows with app icon (or 2-letter monogram),
// active border highlight, left click to activate, middle click to close. Hidden when empty.
Column {
    id: root
    required property var contract
    property bool compact: false
    property string edge: "left"
    required property var barWindow
    required property var skin
    readonly property var t: (skin && skin.tokens) || S.EMPTY_TOKENS

    readonly property var items: contract.detail.items ?? []
    spacing: 4

    readonly property bool hidden: items.length === 0 && contract.state === "empty"
    visible: !hidden

    Repeater {
        model: root.items

        Item {
            id: cell
            required property var modelData
            width: root.width
            height: root.t.icon.tray + 8

            Rectangle {
                anchors.fill: parent
                color: cell.modelData.activated ? root.t.colors.button : "transparent"
                radius: root.t.radii.attention
                border.width: cell.modelData.activated ? 2 : 1
                border.color: cell.modelData.activated ? root.t.colors.focus : root.t.colors.popoverBorder
                opacity: cell.modelData.minimized ? 0.5 : 1
            }
            Image {
                id: iconImg
                anchors.centerIn: parent
                width: root.t.icon.tray
                height: root.t.icon.tray
                sourceSize: Qt.size(root.t.icon.tray, root.t.icon.tray)
                source: cell.modelData.icon ?? ""
                visible: source !== "" && status === Image.Ready
                fillMode: Image.PreserveAspectFit
                asynchronous: true
            }
            Text {
                visible: !iconImg.visible
                anchors.centerIn: parent
                color: root.t.colors.fg
                font.pixelSize: Math.max(9, Math.floor(root.t.icon.tray * 0.6))
                font.bold: true
                text: (cell.modelData.appId || cell.modelData.title || "?").slice(0, 2).toUpperCase()
            }
            MouseArea {
                anchors.fill: parent
                acceptedButtons: Qt.LeftButton | Qt.MiddleButton
                onClicked: (m) => {
                    if (m.button === Qt.MiddleButton) root.contract.invoke("close", { key: cell.modelData.key });
                    else if (m.button === Qt.LeftButton) root.contract.invoke("activate", { key: cell.modelData.key });
                }
            }
        }
    }
}
