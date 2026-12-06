pragma ComponentBehavior: Bound

import QtQuick
import "skin.mjs" as S

// Plain view of the tray contract: the items' own icons (SNI, not the theme), with token
// sizes and colors. Same input as TrayDebug. With no items it falls back to PlainItem
// (hidden when empty, per the skin; shown on error).
//   left click: activate (or the menu, for menu-only items)   right: menu
//   middle: secondaryActivate                                  wheel: scroll
Column {
    id: root
    required property var contract
    // Host → view (Bar.qml, the region protocol): set and kept current by the host.
    property bool compact: false
    property string edge: "left"
    required property var barWindow   // the PanelWindow; the menu is placed relative to it
    required property var skin
    readonly property var t: (skin && skin.tokens) || S.EMPTY_TOKENS

    readonly property var items: contract.detail.items ?? []
    spacing: 4

    // No items, or an error: PlainItem, by URL (sibling types aren't resolved in files
    // reached through Loader.setSource; see API notes).
    Loader {
        active: root.items.length === 0 || root.contract.state === "error"
        visible: active && item !== null && item.visible
        width: root.width
        Component.onCompleted: setSource("PlainItem.qml", { contract: root.contract, width: root.width, skin: root.skin, bar: root.barWindow })
    }
    readonly property bool hidden: root.items.length === 0 && root.contract.state === "empty"
    visible: !hidden

    Repeater {
        model: root.items

        Item {
            id: cell
            required property var modelData
            width: root.width
            height: root.t.icon.tray + 6

            Rectangle {   // a plain marker for items that ask for attention
                anchors.fill: parent
                visible: cell.modelData.status === "needsAttention"
                color: "transparent"
                radius: root.t.radii.attention
                border.width: 2
                border.color: root.t.colors.attention
            }
            Image {
                anchors.centerIn: parent
                width: root.t.icon.tray
                height: root.t.icon.tray
                sourceSize: Qt.size(root.t.icon.tray, root.t.icon.tray)
                source: cell.modelData.icon
                fillMode: Image.PreserveAspectFit
                opacity: cell.modelData.status === "passive" ? 0.5 : 1
            }
            MouseArea {
                anchors.fill: parent
                acceptedButtons: Qt.LeftButton | Qt.RightButton | Qt.MiddleButton
                onClicked: (m) => {
                    const key = cell.modelData.key;
                    const wantMenu = m.button === Qt.RightButton
                        || (m.button === Qt.LeftButton && cell.modelData.onlyMenu);
                    if (wantMenu && cell.modelData.hasMenu) {
                        // Window coordinates: open the menu just past the bar's inner edge.
                        const p = cell.mapToItem(null, 0, 0);
                        root.contract.invoke("menu", { key, window: root.barWindow, x: root.edge === "right" ? p.x : p.x + cell.width, y: p.y });
                    } else if (m.button === Qt.MiddleButton) {
                        root.contract.invoke("secondaryActivate", { key });
                    } else if (m.button === Qt.LeftButton) {
                        root.contract.invoke("activate", { key });
                    }
                }
                onWheel: (w) => root.contract.invoke("scroll", { key: cell.modelData.key, delta: w.angleDelta.y, horizontal: false })
            }
        }
    }
}
