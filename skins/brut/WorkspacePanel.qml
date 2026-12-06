pragma ComponentBehavior: Bound

import QtQuick

// Expanded Workspaces panel (CARGO 02 WKS): 3-column grid of large tiles showing each
// workspace's 5x5 glyph, state markers, and number/name. Keyboard navigation supports
// arrow keys, Tab/Backtab, Home/End, digits 1-9, and Enter/Space to switch and close.
FocusScope {
    id: root
    required property var contract
    required property var host
    property var colors: null

    readonly property var tk: Tokens.ok ? Tokens.t : null
    readonly property var sp: tk ? tk.space.workspace : null
    readonly property var c: tk ? tk.color : null
    readonly property var d: contract ? (contract.detail ?? ({})) : ({})
    readonly property int slotCount: d.slotCount ?? 0
    readonly property var activeSlots: d.activeSlots ?? []
    readonly property var urgentSlots: d.urgentSlots ?? []
    readonly property var existingSlots: d.existingSlots ?? []
    readonly property var slotNames: d.slotNames ?? []
    readonly property int cols: sp ? sp.panelColumns : 1
    readonly property real gap: sp ? sp.panelGap : 0
    readonly property real tileH: sp ? sp.panelTileHeight : 0
    readonly property Item focusTarget: root

    property int selectedIndex: 0
    implicitHeight: grid.implicitHeight

    function stateOf(n) {
        if (urgentSlots.includes(n)) return "urgent";
        if (activeSlots.includes(n)) return "current";
        return existingSlots.includes(n) ? "occupied" : "empty";
    }
    function actionFor(n) {
        return (contract && contract.actions ? contract.actions : []).find(a => a.id === "activate" && a.arg && a.arg.slot === n) ?? null;
    }
    function activateSlot(n) {
        const a = actionFor(n);
        if (a && a.enabled && contract.invoke(a.id, a.arg) && host) host.closePopover();
    }

    Component.onCompleted: {
        const cur = activeSlots.length > 0 ? activeSlots[0] - 1 : 0;
        selectedIndex = cur >= 0 && cur < slotCount ? cur : 0;
    }
    onSlotCountChanged: {
        if (slotCount <= 0) selectedIndex = 0;
        else if (selectedIndex >= slotCount) selectedIndex = slotCount - 1;
    }

    Keys.onPressed: (e) => {
        const n = root.slotCount;
        if (n <= 0) return;
        if (e.key === Qt.Key_Left || e.key === Qt.Key_Backtab) {
            root.selectedIndex = (root.selectedIndex - 1 + n) % n;
            e.accepted = true;
        } else if (e.key === Qt.Key_Right || e.key === Qt.Key_Tab) {
            root.selectedIndex = (root.selectedIndex + 1) % n;
            e.accepted = true;
        } else if (e.key === Qt.Key_Up) {
            root.selectedIndex = root.selectedIndex >= root.cols ? root.selectedIndex - root.cols : (root.selectedIndex - 1 + n) % n;
            e.accepted = true;
        } else if (e.key === Qt.Key_Down) {
            root.selectedIndex = root.selectedIndex + root.cols < n ? root.selectedIndex + root.cols : (root.selectedIndex + 1) % n;
            e.accepted = true;
        } else if (e.key === Qt.Key_Home) {
            root.selectedIndex = 0;
            e.accepted = true;
        } else if (e.key === Qt.Key_End) {
            root.selectedIndex = n - 1;
            e.accepted = true;
        } else if (e.key === Qt.Key_Return || e.key === Qt.Key_Enter || e.key === Qt.Key_Space) {
            root.activateSlot(root.selectedIndex + 1);
            e.accepted = true;
        } else if (e.key >= Qt.Key_1 && e.key <= Qt.Key_9) {
            const slotNum = e.key - Qt.Key_1 + 1;
            if (slotNum <= n) root.activateSlot(slotNum);
            e.accepted = true;
        }
    }

    Grid {
        id: grid
        width: root.width
        columns: root.cols
        spacing: root.gap

        Repeater {
            model: root.slotCount
            Rectangle {
                id: tile
                required property int index
                readonly property int slot: index + 1
                readonly property string st: root.stateOf(slot)
                readonly property bool empty: st === "empty"
                readonly property bool focusedTile: root.focus && root.selectedIndex === index
                readonly property var act: root.actionFor(slot)
                readonly property string slotName: (root.slotNames[index] ?? "")
                readonly property string slotLabel: slotName !== "" ? `${slot} ${slotName}` : String(slot)
                readonly property color ink: !root.c ? "transparent"
                    : st === "current" ? root.c.slotCurrentInk
                    : st === "urgent" ? root.c.slotUrgentInk
                    : st === "occupied" ? root.c.slotOccupiedInk
                    : root.c.slotEmptyInk

                width: Math.floor((grid.width - grid.spacing * Math.max(0, root.cols - 1)) / Math.max(1, root.cols))
                height: root.tileH
                radius: root.tk ? root.tk.radius.small : 0
                color: !root.c ? "transparent"
                    : st === "current" ? root.c.slotCurrent
                    : st === "urgent" ? root.c.slotUrgent
                    : st === "occupied" ? root.c.slotOccupied
                    : root.c.slotEmpty
                border.width: !root.tk ? 0 : focusedTile ? root.tk.space.panel.focusRing : (empty ? 0 : root.tk.border.slot)
                border.color: !root.c ? "transparent" : focusedTile ? (root.colors ? root.colors.focus : root.c.focusAccent) : color
                clip: true

                RoundTile { visible: tile.st === "urgent"; anchors.fill: parent; kind: "fill"; pattern: "urgent"; radius: "small" }
                RoundTile { visible: tile.empty; anchors.fill: parent; kind: "dash"; pattern: "emptyDash"; radius: "small" }

                Item {
                    anchors { left: parent.left; right: parent.right; top: parent.top; bottom: slotLbl.top }
                    Glyph5x5 {
                        anchors.centerIn: parent
                        number: tile.slot
                        size: root.sp ? root.sp.panelGlyph : 0
                        ink: tile.ink
                    }
                }
                Rectangle {
                    visible: tile.st === "current"
                    x: root.sp ? root.sp.markInset + tile.border.width : 0
                    y: x
                    width: root.sp ? root.sp.mark : 0
                    height: width
                    color: root.c ? root.c.slotCurrentMark : "transparent"
                }
                Rectangle {
                    visible: tile.st === "occupied"
                    anchors { right: parent.right; bottom: parent.bottom; margins: root.sp ? root.sp.pipInset + tile.border.width : 0 }
                    width: root.sp ? root.sp.pip : 0
                    height: width
                    color: root.c ? root.c.slotPip : "transparent"
                }
                BText {
                    visible: tile.st === "urgent"
                    anchors { top: parent.top; right: parent.right; rightMargin: root.sp ? root.sp.bangInset : 0 }
                    role: "mono"; size: "slotMark"
                    color: root.c ? root.c.slotUrgentMark : "transparent"
                    text: root.tk ? root.tk.codes.words.urgent : ""
                }
                BText {
                    id: slotLbl
                    anchors {
                        left: parent.left
                        right: parent.right
                        bottom: parent.bottom
                        margins: root.sp ? root.sp.panelPad : 0
                    }
                    horizontalAlignment: Text.AlignHCenter
                    elide: Text.ElideRight
                    role: "mono"; size: "code"; weight: tile.st === "current" ? "bold" : "medium"
                    color: tile.ink
                    text: tile.slotLabel
                }
                MouseArea {
                    anchors.fill: parent
                    hoverEnabled: true
                    cursorShape: tile.act && tile.act.enabled ? Qt.PointingHandCursor : Qt.ArrowCursor
                    onClicked: root.activateSlot(tile.slot)
                }
            }
        }
    }
}
