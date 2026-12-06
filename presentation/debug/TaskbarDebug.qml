pragma ComponentBehavior: Bound

import QtQuick

// Debug view of the taskbar contract: open windows with app icon or label,
// left click to activate, middle click to close.
Column {
    id: root
    required property var contract
    property bool compact: false
    property string edge: "left"
    required property var barWindow

    readonly property var items: contract.detail.items ?? []
    spacing: 4

    Repeater {
        model: root.items

        Item {
            id: cell
            required property var modelData
            width: root.width
            height: 28

            Rectangle {
                anchors.fill: parent
                color: cell.modelData.activated ? "#d8d8d8" : "transparent"
                border.width: cell.modelData.activated ? 2 : 1
                border.color: "black"
            }
            Image {
                id: iconImg
                anchors.centerIn: parent
                width: 20
                height: 20
                sourceSize: Qt.size(20, 20)
                source: cell.modelData.icon ?? ""
                visible: source !== "" && status === Image.Ready
                fillMode: Image.PreserveAspectFit
                asynchronous: true
            }
            Text {
                visible: !iconImg.visible
                anchors.centerIn: parent
                width: parent.width - 4
                horizontalAlignment: Text.AlignHCenter
                elide: Text.ElideRight
                color: "black"
                font.pixelSize: 10
                font.bold: cell.modelData.activated
                text: cell.modelData.appId || cell.modelData.title || "?"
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
