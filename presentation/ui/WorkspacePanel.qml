pragma ComponentBehavior: Bound

import QtQuick

// Expanded Workspaces panel: 3-column grid of large Slot tiles showing each workspace's
// 5x5 glyph, state markers, and number/name. Under it, where the compositor has layouts, a button
// that says the current one and switches to the next (also L, or Tab past the last slot).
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

    readonly property var layoutContract: host && host.byName ? (host.byName.layout ?? null) : null
    readonly property var nextLayout: (layoutContract ? layoutContract.actions ?? [] : []).find(a => a.id === "setLayout" && a.role === "primary" && a.enabled) ?? null
    readonly property bool hasLayout: layoutContract !== null && layoutContract.state === "ok" && nextLayout !== null
    readonly property int stops: slotCount + (hasLayout ? 1 : 0)   // the slots, then the button

    property int selectedIndex: 0
    readonly property bool onLayout: hasLayout && selectedIndex === slotCount
    readonly property string selected: onLayout ? "layout" : `slot:${selectedIndex + 1}`   // for the dump
    implicitHeight: grid.implicitHeight + (hasLayout ? gap + layoutBtn.height : 0)
    function switchLayout() { if (hasLayout) layoutContract.invoke(nextLayout.id, nextLayout.arg); }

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
    onStopsChanged: selectedIndex = Math.max(0, Math.min(selectedIndex, stops - 1))

    Keys.onPressed: (e) => {
        const n = root.stops;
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
            if (root.onLayout) root.switchLayout();
            else root.activateSlot(root.selectedIndex + 1);
            e.accepted = true;
        } else if (e.key === Qt.Key_L) {
            root.switchLayout();
            e.accepted = true;
        } else if (e.key >= Qt.Key_1 && e.key <= Qt.Key_9) {
            const slotNum = e.key - Qt.Key_1 + 1;
            if (slotNum <= root.slotCount) root.activateSlot(slotNum);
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
            Slot {
                required property int index
                readonly property int slotNum: index + 1
                readonly property string slotName: (root.slotNames[index] ?? "")
                width: Math.floor((grid.width - grid.spacing * Math.max(0, root.cols - 1)) / Math.max(1, root.cols))
                height: root.tileH
                number: slotNum
                slotState: root.stateOf(slotNum)
                action: root.actionFor(slotNum)
                glyphSize: root.sp ? root.sp.panelGlyph : 0
                labelText: slotName !== "" ? `${slotNum} ${slotName}` : String(slotNum)
                focused: root.focus && root.selectedIndex === index
                focusColor: !root.c ? "transparent" : (root.colors ? root.colors.focus : root.c.accent)
                onActivated: root.activateSlot(slotNum)
            }
        }
    }

    Rectangle {
        id: layoutBtn
        readonly property string hitRole: root.hasLayout ? "layout:switch" : ""
        readonly property var btn: root.tk ? root.tk.space.panel : null
        visible: root.hasLayout
        anchors { top: grid.bottom; topMargin: root.gap }
        width: root.width
        height: btn ? btn.buttonHeight : 0
        radius: root.tk ? root.tk.radius.small : 0
        color: !root.c ? "transparent" : layoutArea.containsMouse ? Tokens.alpha(root.c.ink, "hover") : root.c.recess
        border.width: !root.tk ? 0 : root.focus && root.onLayout ? btn.focusRing : root.tk.border.row
        border.color: !root.c ? "transparent" : root.focus && root.onLayout ? (root.colors ? root.colors.focus : root.c.accent) : root.c.line
        Row {
            anchors.centerIn: parent
            spacing: layoutBtn.btn ? layoutBtn.btn.buttonSpacing : 0
            Icon {
                anchors.verticalCenter: parent.verticalCenter
                name: ({ dwindle: "layoutDwindle", scroll: "layoutScroll" })[root.layoutContract ? root.layoutContract.detail.mode : ""] ?? "layout"
            }
            BText {
                anchors.verticalCenter: parent.verticalCenter
                role: "mono"; size: "code"; weight: "bold"
                color: root.c ? root.c.ink : "transparent"
                text: root.hasLayout ? `${root.layoutContract.label} → ${root.nextLayout.label}` : ""
            }
        }
        MouseArea {
            id: layoutArea
            anchors.fill: parent
            hoverEnabled: true
            cursorShape: Qt.PointingHandCursor
            onClicked: root.switchLayout()
        }
    }
}
