pragma ComponentBehavior: Bound

import QtQuick

// Tray icons in a grid, each with the item's input when `interactive`.
// An item asking for attention gets an indicator underline.
Grid {
    id: root
    required property var contract
    property var items: []
    property bool interactive: false
    property string edge: "left"
    property var window: null
    property real cell: 0
    property real icon: 0
    Repeater {
        model: root.items
        Item {
            id: cellItem
            required property var modelData
            width: root.cell
            height: width
            Image {
                anchors.centerIn: parent
                width: root.icon
                height: width
                sourceSize: Qt.size(width, height)
                source: cellItem.modelData.icon
                fillMode: Image.PreserveAspectFit
                asynchronous: true
            }
            Rectangle {
                visible: cellItem.modelData.status === "needsAttention"
                anchors { left: parent.left; right: parent.right; bottom: parent.bottom }
                height: Tokens.ok ? Tokens.t.border.bar : 0
                color: Tokens.ok ? Tokens.t.color.warning : "transparent"
            }
            MouseArea {
                enabled: root.interactive
                anchors.fill: parent
                acceptedButtons: Qt.LeftButton | Qt.RightButton | Qt.MiddleButton
                onClicked: (m) => {
                    const key = cellItem.modelData.key;
                    const wantMenu = m.button === Qt.RightButton || (m.button === Qt.LeftButton && cellItem.modelData.onlyMenu);
                    if (wantMenu && cellItem.modelData.hasMenu) {
                        const p = cellItem.mapToItem(null, 0, 0);
                        root.contract.invoke("menu", {
                            key,
                            window: root.window,
                            x: root.edge === "right" ? p.x : (root.edge === "top" || root.edge === "bottom") ? p.x : p.x + cellItem.width,
                            y: root.edge === "top" ? p.y + cellItem.height : p.y,
                        });
                    } else if (m.button === Qt.MiddleButton) root.contract.invoke("secondaryActivate", { key });
                    else if (m.button === Qt.LeftButton) root.contract.invoke("activate", { key });
                }
                onWheel: (w) => root.contract.invoke("scroll", { key: cellItem.modelData.key, delta: w.angleDelta.y, horizontal: false })
            }
        }
    }
}
