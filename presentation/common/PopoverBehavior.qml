pragma ComponentBehavior: Bound

import QtQuick
import Quickshell
import Quickshell.Wayland
import "popover.mjs" as P

// The popover's behaviour, for any Contract and any look. It knows no component and no
// skin: a look (debug/DebugPopover.qml, plain/PlainPopover.qml) derives from it and gives
// its geometry numbers, its surface colour and its parts as delegates.
// A layer surface on the bar's edge (Overlay, exclusive zone 0, so it sits beside the bar's
// zone) that takes the keyboard while open (Exclusive), so it works with no mouse:
//   Tab / Shift+Tab: move between buttons     Enter / Space: press
//   Up / Down: the "up" / "down" actions (volume, brightness), else move between buttons
//   Esc: close (the Bar runs "dismiss" actions, e.g. cancels a pending power confirm)
// It closes itself after 30 s without input, so a forgotten popover can't hold the keyboard.
// Focus starts on the first enabled button and goes back there when the list of actions
// changes (power: request → confirm puts it on cancel); otherwise it stays put. Actions with
// a `section` sit under that section's header row (detail.sections), which takes no focus.
// Taller than the output, it scrolls, and keeps the focused button in view.
//
// Delegates: each root declares `property var ctx`, which this sets (and keeps current):
//   frame          (none)                  behind everything, fills the window; optional
//   header         { contract, width }
//   body           { contract, width }     detail lines, meter
//   sectionHeader  { head, index, width }  head: one of detail.sections
//   button         { action, label, enabled, focused, pressed, reason, current, width }
//                  current: disabled with reason "current" (the selected entry)
//   footer         { reasons, width }      why buttons are disabled; only loaded if any
// Placement, chosen by the look: "beside" (a gap from the bar) or "expandFromAnchor" (flush
// against the bar's inner edge, top at the anchor's top; see popover.mjs).
PanelWindow {
    FrameProbe { name: "popover" }   // frames rendered, for the idle test (FrameMeter)
    id: pop
    required property var host      // the Bar: edge, screen, closePopover()
    property var contract: null
    property var anchorRect: null   // the opened item's rect in output coordinates (Bar.qml)

    // The look supplies all of these: common/ has no colours or sizes of its own.
    required property string placement
    required property real popWidth
    required property real padding       // inside the frame, around the content
    required property real edgeGap       // beside: the gap between the bar and the popover
    required property real rowSpacing    // between header, body, buttons and footer
    required property real buttonSpacing
    required property color surfaceColor
    property Component frame: null
    required property Component header
    required property Component body
    required property Component sectionHeader
    required property Component button
    required property Component footer

    readonly property var actions: contract ? (contract.actions ?? []) : []
    readonly property var ordered: P.rows(actions, contract ? contract.detail.sections : [])
    readonly property var reasons: P.reasons(actions)
    readonly property real outH: screen ? screen.height : 768
    readonly property var at: P.place(placement, anchorRect, implicitHeight, outH, edgeGap)

    visible: contract !== null
    screen: host.screen
    anchors {
        left: host.edge === "left"
        right: host.edge === "right"
        top: true
    }
    margins.top: at.top
    margins.left: host.edge === "left" ? at.side : 0
    margins.right: host.edge === "right" ? at.side : 0
    implicitWidth: popWidth
    implicitHeight: P.fitHeight(placement, col.implicitHeight, padding, outH)
    exclusionMode: ExclusionMode.Normal
    exclusiveZone: 0
    color: surfaceColor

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
    function focusRow(i) {
        const b = i >= 0 ? buttons.itemAt(i) : null;
        if (b) b.forceActiveFocus();
        else scope.forceActiveFocus();
    }
    // Scroll so `item` (a button) is fully visible.
    function reveal(item) {
        const y = item.mapToItem(col, 0, 0).y;
        if (y < flick.contentY) flick.contentY = y;
        else if (y + item.height > flick.contentY + flick.height) flick.contentY = y + item.height - flick.height;
    }

    // The buttons are rebuilt on every contract change. If the same actions are listed (a
    // volume step), focus stays on the same button; if the list changed (power: request →
    // confirm), it goes to the first enabled one, which is the safe choice (cancel).
    property int focusIndex: 0
    property string actionsKey: ""
    onOrderedChanged: {
        const key = P.actionsKey(ordered);
        const same = key === actionsKey;
        actionsKey = key;
        // Focus in the body (a look's slider, Stage 10c) stays there while the list is the same:
        // a slider's own `set` re-derives the contract on every step. `focus`, not activeFocus
        // (the window loses the keyboard briefly; see info()).
        if (same && bodyLd.focus) return;
        if (visible) Qt.callLater(() => focusRow(P.focusAfter(ordered, same, focusIndex)));
    }
    onVisibleChanged: if (visible) { idle.restart(); Qt.callLater(() => focusRow(P.focusAfter(ordered, false, 0))); } else idle.stop()

    // For the dump (tests, debugging): where it is, what has focus, whether that is in view.
    // `focus`, not `activeFocus`: the window loses the keyboard for a moment whenever a new
    // keyboard appears (each wtype run in the tests), and gets the same item back after.
    function info() {
        const b = buttons.itemAt(focusIndex);
        const row = ordered[focusIndex];
        const focused = b && b.focus && row && row.action ? row.action : null;
        const y = b ? b.mapToItem(col, 0, 0).y : 0;
        return {
            placement: placement, anchor: anchorRect, top: at.top, side: at.side,
            width: implicitWidth, height: implicitHeight, contentHeight: col.implicitHeight,
            viewHeight: flick.height, scrollY: flick.contentY,
            // The body delegate's rect in window coordinates (tests: where a look put a slider).
            body: (() => { const b = bodyLd.mapToItem(null, 0, 0); return { x: b.x, y: b.y, width: bodyLd.width, height: bodyLd.height }; })(),
            focus: focused ? focused.id + (focused.arg !== undefined ? " " + JSON.stringify(focused.arg) : "") : "",
            focusInView: focused !== null && y >= flick.contentY && y + b.height <= flick.contentY + flick.height,
        };
    }

    Timer {
        id: idle
        interval: 30000
        onTriggered: pop.host.closePopover()
    }

    Loader {
        anchors.fill: parent
        sourceComponent: pop.frame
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
            x: pop.padding
            y: pop.padding
            width: pop.implicitWidth - 2 * pop.padding
            height: pop.implicitHeight - 2 * pop.padding
            contentHeight: col.implicitHeight
            clip: true
            boundsBehavior: Flickable.StopAtBounds

            // A delegate with zero height (a body with nothing to show) takes no room or
            // spacing: Column skips zero-sized items, as it skips invisible ones.
            Column {
                id: col
                width: flick.width
                spacing: pop.rowSpacing

                Loader {
                    id: headLd
                    width: col.width
                    sourceComponent: pop.header
                    Binding { target: headLd.item; property: "ctx"; value: ({ contract: pop.contract, width: col.width }) }
                }
                Loader {
                    id: bodyLd
                    width: col.width
                    sourceComponent: pop.body
                    Binding { target: bodyLd.item; property: "ctx"; value: ({ contract: pop.contract, width: col.width }) }
                }
                Flow {
                    width: col.width
                    spacing: pop.buttonSpacing
                    Repeater {
                        id: buttons
                        model: pop.ordered
                        // A button (the focus target is this Item), or a section header, full
                        // width, so it starts a row and its buttons flow after it.
                        Item {
                            id: btn
                            required property var modelData
                            required property int index
                            readonly property var action: modelData.action
                            readonly property var head: modelData.head
                            onActiveFocusChanged: if (activeFocus) { pop.focusIndex = index; pop.reveal(btn); }
                            width: head ? col.width : part.width
                            height: part.height
                            activeFocusOnTab: action !== null && action.enabled
                            Keys.onReturnPressed: if (btn.action) pop.press(btn.action)
                            Keys.onEnterPressed: if (btn.action) pop.press(btn.action)
                            Keys.onSpacePressed: if (btn.action) pop.press(btn.action)
                            Loader {
                                id: part
                                sourceComponent: btn.head ? pop.sectionHeader : pop.button
                                Binding {
                                    target: part.item
                                    property: "ctx"
                                    value: btn.head ? { head: btn.head, index: btn.index, width: col.width } : {
                                        action: btn.action, label: btn.action.label, enabled: btn.action.enabled,
                                        focused: btn.activeFocus, pressed: mouse.pressed, reason: btn.action.reason ?? "",
                                        current: !btn.action.enabled && btn.action.reason === "current", width: col.width,
                                    }
                                }
                            }
                            MouseArea {
                                id: mouse
                                anchors.fill: parent
                                enabled: btn.action !== null
                                onClicked: if (btn.action) pop.press(btn.action)
                            }
                        }
                    }
                }
                Loader {
                    id: footLd
                    width: col.width
                    active: pop.reasons.length > 0
                    visible: active   // an unloaded Loader keeps its last height; hidden, Column skips it
                    sourceComponent: pop.footer
                    Binding { target: footLd.item; property: "ctx"; value: ({ reasons: pop.reasons, width: col.width }) }
                }
            }
        }
    }
}
