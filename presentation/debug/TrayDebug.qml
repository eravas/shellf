pragma ComponentBehavior: Bound

import QtQuick

// Debug view of the tray contract. The generic DebugItem can't show icons or take clicks,
// so the tray has its own (architecture: "a component gets its own debug file only if the
// generic view hides something it needs to show"). Reads the contract only.
//   left click: activate (or the menu, for menu-only items)   right: menu
//   middle: secondaryActivate                                  wheel: scroll
Column {
    id: root
    required property var contract
    // Host → view (Bar.qml, the region protocol): set and kept current by the host.
    property bool compact: false
    property string edge: "left"
    required property var barWindow   // the PanelWindow; the menu is placed relative to it

    readonly property var items: contract.detail.items ?? []
    spacing: 4

    // No items (or not ready, or an error): fall back to the plain text form.
    // By URL, not as a type: under 0.3.2 `DebugItem` is "not a type" in a file reached only
    // through Loader.setSource (inference: Quickshell resolves types for scanned files only).
    Loader {
        active: root.items.length === 0 || root.contract.state === "error"
        visible: active
        width: root.width
        Component.onCompleted: setSource("DebugItem.qml", { contract: root.contract, width: root.width, bar: root.barWindow })
    }

    Repeater {
        model: root.items

        Item {
            id: cell
            required property var modelData
            width: root.width
            height: 30

            Rectangle {   // a plain marker for items that ask for attention
                anchors.fill: parent
                visible: cell.modelData.status === "needsAttention"
                color: "transparent"
                border.width: 2
                border.color: "black"
            }
            Image {
                anchors.centerIn: parent
                width: 24
                height: 24
                sourceSize: Qt.size(24, 24)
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
