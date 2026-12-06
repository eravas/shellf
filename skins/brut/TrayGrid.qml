pragma ComponentBehavior: Bound

import QtQuick

// Tray icons (the items' own SNI icons) in a grid, each with the item's input when
// `interactive`: left activate (or the menu, for menu-only items), right the menu, middle
// secondary, wheel scroll. An item asking for attention gets an orange underline.
// Used by the collapsed tray (a preview, not interactive: a click there expands the module)
// and by its expanded panel (every item, interactive). `window` is the window the grid is
// drawn in (the menu opens relative to it); positions are mapped into that window's scene.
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
            Rectangle {   // asks for attention: an orange underline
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
                        root.contract.invoke("menu", { key, window: root.window, x: root.edge === "right" ? p.x : p.x + cellItem.width, y: p.y });
                    } else if (m.button === Qt.MiddleButton) root.contract.invoke("secondaryActivate", { key });
                    else if (m.button === Qt.LeftButton) root.contract.invoke("activate", { key });
                }
                onWheel: (w) => root.contract.invoke("scroll", { key: cellItem.modelData.key, delta: w.angleDelta.y, horizontal: false })
            }
        }
    }
}
