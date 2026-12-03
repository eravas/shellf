pragma ComponentBehavior: Bound

import QtQuick
import Quickshell
import Quickshell.Wayland

// Debug popover for any Contract: its label, state and detail as text, and one button per
// action. Everything it can do comes from contract.actions; it knows no component.
// A layer surface beside the bar (exclusive zone 0 keeps it clear of the bar's zone). It
// takes the keyboard while open (Exclusive), so it works with no mouse:
//   Tab / Shift+Tab: move between buttons     Enter / Space: press
//   Up / Down: the "up" / "down" actions (volume, brightness), else move between buttons
//   Esc: close (a "dismiss" action, e.g. a pending power confirm, is invoked first)
// It closes itself after 30 s without input, so a forgotten popover can't hold the keyboard.
PanelWindow {
    id: pop
    required property var host      // the Bar: edge, screen, closePopover()
    property var contract: null
    property real atY: 0

    readonly property var actions: contract ? (contract.actions ?? []) : []
    readonly property var shown: actions.filter(a => !a.hidden)   // hidden: run by role only

    visible: contract !== null
    screen: host.screen
    anchors {
        left: host.edge === "left"
        right: host.edge === "right"
        top: true
    }
    margins.top: Math.max(0, Math.min(atY, (screen ? screen.height : 768) - implicitHeight))
    implicitWidth: 300
    implicitHeight: body.implicitHeight + 16
    exclusionMode: ExclusionMode.Normal
    exclusiveZone: 0
    color: "white"

    WlrLayershell.namespace: "shellf-popover"
    WlrLayershell.layer: WlrLayer.Overlay
    WlrLayershell.keyboardFocus: WlrKeyboardFocus.Exclusive

    function roleAction(role) {
        const a = actions.find(x => x.role === role && x.enabled);
        if (a) contract.invoke(a.id, a.arg);
        return !!a;
    }
    function press(a) {
        idle.restart();
        if (!a.enabled) return;
        if (contract.invoke(a.id, a.arg) && a.closes) host.closePopover();
    }
    // Focus the first enabled button (actions are ordered so that it is the safe one).
    function focusAt(i) {
        const b = buttons.itemAt(i);
        if (b && shown[i] && shown[i].enabled) b.forceActiveFocus();
        else focusFirst();
    }
    function focusFirst() {
        for (let i = 0; i < buttons.count; i++) {
            const b = buttons.itemAt(i);
            if (b && shown[i].enabled) { b.forceActiveFocus(); return; }
        }
        scope.forceActiveFocus();
    }
    // A detail value as one short line. Lists of objects (networks, devices) show as a
    // count: the buttons below list them.
    function show(v) {
        if (Array.isArray(v) && v.length > 0 && typeof v[0] === "object") return `${v.length} entries`;
        const s = v === null || v === undefined ? "—" : typeof v === "object" ? JSON.stringify(v) : String(v);
        return s.length > 90 ? s.slice(0, 89) + "…" : s;
    }

    // The buttons are rebuilt on every contract change. If the same actions are listed (a
    // volume step), focus stays on the same button; if the list changed (power: request →
    // confirm), it goes to the first, which is the safe choice (cancel).
    property int focusIndex: 0
    property string actionsKey: ""
    onShownChanged: {
        const key = shown.map(a => a.id + JSON.stringify(a.arg ?? null)).join("|");
        const same = key === actionsKey;
        actionsKey = key;
        if (visible) Qt.callLater(() => same ? focusAt(focusIndex) : focusFirst());
    }
    onVisibleChanged: if (visible) { idle.restart(); Qt.callLater(focusFirst); } else idle.stop()

    Timer {
        id: idle
        interval: 30000
        onTriggered: pop.host.closePopover()
    }

    FocusScope {
        id: scope
        anchors.fill: parent
        focus: true
        Keys.onPressed: (e) => {
            idle.restart();
            if (e.key === Qt.Key_Escape) { pop.host.closePopover(); e.accepted = true; }
            else if (e.key === Qt.Key_Up) { if (!pop.roleAction("up")) scope.nextItemInFocusChain(false)?.forceActiveFocus(); e.accepted = true; }
            else if (e.key === Qt.Key_Down) { if (!pop.roleAction("down")) scope.nextItemInFocusChain(true)?.forceActiveFocus(); e.accepted = true; }
        }

        Column {
            id: body
            x: 8
            y: 8
            width: pop.implicitWidth - 16
            spacing: 4

            Text {
                width: body.width
                text: pop.contract ? `${pop.contract.name}: ${pop.contract.label}  (${pop.contract.state}, ${pop.contract.level})` : ""
                font.pixelSize: 14
                font.bold: true
                wrapMode: Text.WrapAnywhere
            }
            Repeater {
                model: pop.contract ? Object.keys(pop.contract.detail).filter(k => k !== "items") : []
                Text {
                    required property string modelData
                    width: body.width
                    text: `${modelData}: ${pop.show(pop.contract.detail[modelData])}`
                    font.pixelSize: 11
                    wrapMode: Text.WrapAnywhere
                    visible: modelData !== "error" || pop.contract.detail.error !== ""
                }
            }
            Flow {
                width: body.width
                spacing: 4
                Repeater {
                    id: buttons
                    model: pop.shown
                    Rectangle {
                        id: btn
                        required property var modelData
                        required property int index
                        readonly property var action: modelData
                        onActiveFocusChanged: if (activeFocus) pop.focusIndex = index
                        width: txt.implicitWidth + 16
                        height: 26
                        activeFocusOnTab: action.enabled
                        border.width: activeFocus ? 3 : 1
                        border.color: "black"
                        opacity: action.enabled ? 1 : 0.4
                        Keys.onReturnPressed: pop.press(btn.action)
                        Keys.onEnterPressed: pop.press(btn.action)
                        Keys.onSpacePressed: pop.press(btn.action)
                        Text {
                            id: txt
                            anchors.centerIn: parent
                            text: btn.action.label
                            font.pixelSize: 13
                        }
                        MouseArea {
                            anchors.fill: parent
                            onClicked: pop.press(btn.action)
                        }
                    }
                }
            }
            Text {   // why buttons are disabled, each reason once
                width: body.width
                text: pop.shown.filter(a => !a.enabled && a.reason && a.reason !== "current").map(a => a.reason).filter((v, i, xs) => xs.indexOf(v) === i).slice(0, 3).join("\n")
                visible: text !== ""
                font.pixelSize: 10
                opacity: 0.7
                wrapMode: Text.WrapAnywhere
            }
        }
    }
}
