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
// Actions with a `section` are grouped under that section's header (detail.sections:
// [{ key, title, body, level }], e.g. one per notification). Taller than the screen, it
// scrolls, and keeps the focused button in view.
PanelWindow {
    id: pop
    required property var host      // the Bar: edge, screen, closePopover()
    property var contract: null
    property real atY: 0

    readonly property var actions: contract ? (contract.actions ?? []) : []
    readonly property var shown: actions.filter(a => !a.hidden)   // hidden: run by role only
    // Buttons in order: unsectioned first, then each section's, the first one carrying its header.
    readonly property var ordered: {
        const secs = pop.contract ? (pop.contract.detail.sections ?? []) : [];
        const out = shown.filter(a => !a.section || !secs.some(s => s.key === a.section)).map(a => ({ action: a, head: null }));
        for (const sec of secs) {
            const own = shown.filter(a => a.section === sec.key);
            if (own.length === 0) continue;
            out.push({ action: null, head: sec });   // a header row: not focusable
            for (const a of own) out.push({ action: a, head: null });
        }
        return out;
    }

    visible: contract !== null
    screen: host.screen
    anchors {
        left: host.edge === "left"
        right: host.edge === "right"
        top: true
    }
    margins.top: Math.max(0, Math.min(atY, (screen ? screen.height : 768) - implicitHeight))
    implicitWidth: 300
    implicitHeight: Math.min(body.implicitHeight + 16, (screen ? screen.height : 768) - 16)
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
        if (b && ordered[i] && ordered[i].action && ordered[i].action.enabled) b.forceActiveFocus();
        else focusFirst();
    }
    function focusFirst() {
        for (let i = 0; i < buttons.count; i++) {
            const b = buttons.itemAt(i);
            if (b && ordered[i].action && ordered[i].action.enabled) { b.forceActiveFocus(); return; }
        }
        scope.forceActiveFocus();
    }
    // Scroll so `item` (a button, with its header) is fully visible.
    function reveal(item) {
        const y = item.mapToItem(body, 0, 0).y;
        if (y < flick.contentY) flick.contentY = y;
        else if (y + item.height > flick.contentY + flick.height) flick.contentY = y + item.height - flick.height;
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
    onOrderedChanged: {
        const key = ordered.filter(o => o.action).map(o => o.action.id + JSON.stringify(o.action.arg ?? null)).join("|");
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

        Flickable {
            id: flick
            x: 8
            y: 8
            width: pop.implicitWidth - 16
            height: pop.implicitHeight - 16
            contentHeight: body.implicitHeight
            clip: true
            boundsBehavior: Flickable.StopAtBounds

            Column {
                id: body
                width: flick.width
                spacing: 4

                Text {
                    width: body.width
                    text: pop.contract ? `${pop.contract.name}: ${pop.contract.label}  (${pop.contract.state}, ${pop.contract.level})` : ""
                    font.pixelSize: 14
                    font.bold: true
                    wrapMode: Text.WrapAnywhere
                }
                Repeater {
                    model: pop.contract ? Object.keys(pop.contract.detail).filter(k => !["items", "sections", "popups"].includes(k)) : []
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
                        model: pop.ordered
                        // A button (the focus target is this Item), or a section header: full
                        // width, so it starts a row and its buttons flow after it.
                        Item {
                            id: btn
                            required property var modelData
                            required property int index
                            readonly property var action: modelData.action
                            readonly property var head: modelData.head
                            onActiveFocusChanged: if (activeFocus) { pop.focusIndex = index; pop.reveal(btn); }
                            width: head ? body.width : face.width
                            height: head ? headCol.implicitHeight : face.height
                            activeFocusOnTab: action !== null && action.enabled
                            Keys.onReturnPressed: if (btn.action) pop.press(btn.action)
                            Keys.onEnterPressed: if (btn.action) pop.press(btn.action)
                            Keys.onSpacePressed: if (btn.action) pop.press(btn.action)
                            Column {
                                id: headCol
                                visible: btn.head !== null
                                width: body.width
                                Text {
                                    width: parent.width
                                    text: btn.head ? (btn.head.level === "critical" ? "!! " : "") + btn.head.title : ""
                                    font.pixelSize: 12
                                    font.bold: true
                                    elide: Text.ElideRight
                                }
                                Text {
                                    width: parent.width
                                    text: btn.head ? btn.head.body : ""
                                    visible: text !== ""
                                    font.pixelSize: 11
                                    wrapMode: Text.WrapAnywhere
                                    maximumLineCount: 3
                                    elide: Text.ElideRight
                                }
                            }
                            Rectangle {
                                id: face
                                visible: btn.action !== null
                                width: txt.implicitWidth + 16
                                height: 26
                                border.width: btn.activeFocus ? 3 : 1
                                border.color: "black"
                                opacity: btn.action && btn.action.enabled ? 1 : 0.4
                                Text {
                                    id: txt
                                    anchors.centerIn: parent
                                    text: btn.action ? btn.action.label : ""
                                    font.pixelSize: 13
                                }
                                MouseArea {
                                    anchors.fill: parent
                                    onClicked: if (btn.action) pop.press(btn.action)
                                }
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
}
