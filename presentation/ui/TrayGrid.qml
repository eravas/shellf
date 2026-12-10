pragma ComponentBehavior: Bound

import QtQuick

// Tray icons in a grid, each with mouse + keyboard input when `interactive`.
// An item asking for attention gets an indicator underline; keyboard selection gets an accent ring.
FocusScope {
    id: root
    required property var contract
    property var items: []
    property bool interactive: false
    property string edge: "left"
    property var window: null
    property int columns: 1
    property real spacing: 0
    property real cell: 0
    property real icon: 0
    property int selectedIndex: 0
    readonly property Item focusTarget: root

    implicitWidth: grid.implicitWidth
    implicitHeight: grid.implicitHeight

    onItemsChanged: {
        if (items.length === 0) selectedIndex = 0;
        else if (selectedIndex >= items.length) selectedIndex = items.length - 1;
    }

    function openItemMenu(idx) {
        const it = items[idx];
        const ci = cellRep.itemAt(idx);
        if (!it || !ci || !it.hasMenu) return;
        const p = ci.mapToItem(null, 0, 0);
        contract.invoke("menu", {
            key: it.key,
            window: root.window,
            x: root.edge === "right" ? p.x : (root.edge === "top" || root.edge === "bottom") ? p.x : p.x + ci.width,
            y: root.edge === "top" ? p.y + ci.height : p.y,
        });
    }

    function activateSelected(wantMenu) {
        const it = items[selectedIndex];
        if (!it) return;
        if ((wantMenu || it.onlyMenu) && it.hasMenu) openItemMenu(selectedIndex);
        else contract.invoke("activate", { key: it.key });
    }

    Keys.onPressed: (e) => {
        if (!root.interactive) return;
        const n = root.items.length;
        if (n <= 0) return;
        const cols = Math.max(1, root.columns);
        if (e.key === Qt.Key_Left || e.key === Qt.Key_Backtab || e.key === Qt.Key_H) {
            root.selectedIndex = (root.selectedIndex - 1 + n) % n;
            e.accepted = true;
        } else if (e.key === Qt.Key_Right || e.key === Qt.Key_Tab || e.key === Qt.Key_J) {
            root.selectedIndex = (root.selectedIndex + 1) % n;
            e.accepted = true;
        } else if (e.key === Qt.Key_Up) {
            root.selectedIndex = root.selectedIndex >= cols ? root.selectedIndex - cols : (root.selectedIndex - 1 + n) % n;
            e.accepted = true;
        } else if (e.key === Qt.Key_Down) {
            root.selectedIndex = root.selectedIndex + cols < n ? root.selectedIndex + cols : (root.selectedIndex + 1) % n;
            e.accepted = true;
        } else if (e.key === Qt.Key_Home) {
            root.selectedIndex = 0;
            e.accepted = true;
        } else if (e.key === Qt.Key_End) {
            root.selectedIndex = n - 1;
            e.accepted = true;
        } else if (e.key === Qt.Key_Return || e.key === Qt.Key_Enter || e.key === Qt.Key_Space) {
            root.activateSelected(false);
            e.accepted = true;
        } else if (e.key === Qt.Key_M) {
            root.activateSelected(true);
            e.accepted = true;
        }
    }

    Grid {
        id: grid
        columns: root.columns
        spacing: root.spacing
        Repeater {
            id: cellRep
            model: root.items
            Item {
                id: cellItem
                required property var modelData
                required property int index
                readonly property string hitRole: root.interactive ? `tray:${modelData.key}` : ""
                readonly property bool focusedCell: root.interactive && root.focus && root.selectedIndex === index
                width: root.cell
                height: width
                Rectangle {
                    anchors.fill: parent
                    radius: Tokens.ok ? Tokens.t.radius.small : 0
                    color: "transparent"
                    border.width: cellItem.focusedCell && Tokens.ok ? Tokens.t.space.panel.focusRing : 0
                    border.color: Tokens.ok ? Tokens.t.color.accent : "transparent"
                }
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
                    color: Tokens.ok ? Tokens.t.color.accent : "transparent"
                }
                MouseArea {
                    enabled: root.interactive
                    anchors.fill: parent
                    acceptedButtons: Qt.LeftButton | Qt.RightButton | Qt.MiddleButton
                    onClicked: (m) => {
                        const key = cellItem.modelData.key;
                        const wantMenu = m.button === Qt.RightButton || (m.button === Qt.LeftButton && cellItem.modelData.onlyMenu);
                        if (wantMenu && cellItem.modelData.hasMenu) root.openItemMenu(cellItem.index);
                        else if (m.button === Qt.MiddleButton) root.contract.invoke("secondaryActivate", { key });
                        else if (m.button === Qt.LeftButton) root.contract.invoke("activate", { key });
                    }
                    onWheel: (w) => root.contract.invoke("scroll", { key: cellItem.modelData.key, delta: w.angleDelta.y, horizontal: false })
                }
            }
        }
    }
}
