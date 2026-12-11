pragma ComponentBehavior: Bound

import QtQuick
import "popover.mjs" as P

// The popover's behaviour as an Item, for any Contract and any look, in any window (Stage
// 10c: a layer surface of its own, PopoverBehavior.qml, or the bar's window when a module
// expands in place). It knows no component, no skin and no window:
//   Tab / Shift+Tab: move between buttons     Enter / Space: press
//   Up / Down: the "up" / "down" actions (volume, brightness), else move between buttons
//   Esc: host.closePopover() (the Bar runs "dismiss" actions, e.g. cancels a power confirm)
// It asks its host to close after 30 s without input, so a forgotten popover can't hold the
// keyboard. Focus starts on the first enabled button when it becomes `active`, and goes back
// there when the list of actions changes (power: request → confirm puts it on cancel);
// otherwise it stays put (and stays in the body, a look's slider, while the list is the same).
// Actions with a `section` sit under that section's header row (detail.sections), which takes
// no focus. Content taller than the core's height scrolls and keeps the focused button in view.
// The host sets width and height (laid out once at its final size; implicitHeight is what the
// content wants), and `active` while it is shown.
//
// Delegates: each root declares `property var ctx`, which this sets (and keeps current):
//   frame          { contract }            behind everything, fills the core; optional
//   header         { contract, width }
//   body           { contract, width, touch }  detail lines, meter, a slider; touch(): the body
//                                          handled a key itself, so restart the idle timer
//   sectionHeader  { head, index, width, contract }  head: one of detail.sections
//   button         { action, label, enabled, focused, pressed, reason, current, width, contract }
//                  current: disabled with reason "current" (the selected entry)
//   footer         { reasons, width, contract }  why buttons are disabled; only loaded if any
// Since Stage 10e a look may also give `omit` (function(action, contract) → true for an
// action it draws in its body: brut's slider owns set and the steps, its icon the mute) and
// `bodyFirst` (function(contract) → true to start focus in the body, on the body item's
// `focusTarget`). An omitted action gets no button and no footer reason; its role still
// works (Up/Down, primary).
Item {
    id: core
    required property var host      // closePopover()
    property var contract: null
    property bool active: false

    // The look supplies all of these: common/ has no colours or sizes of its own.
    required property real padding       // inside the frame, around the content
    required property real rowSpacing    // between header, body, buttons and footer
    required property real buttonSpacing
    property Component frame: null
    property var omit: null          // function(action, contract) → bool, or null
    property var extra: null         // function(contract) → the look's own actions, after the contract's: { id, label, enabled, run() }
    property var bodyFirst: null     // function(contract) → bool, or null
    // The content's opacity, not the frame's (Stage 10e): a module that transforms into its
    // expanded form shows its frame growing while the content fades in (Bar.qml crossfade).
    property real contentOpacity: 1
    required property Component header
    required property Component body
    required property Component sectionHeader
    required property Component button
    required property Component footer

    readonly property var actions: contract ? (contract.actions ?? []) : []
    readonly property var listed: (omit ? actions.filter(a => !omit(a, contract)) : actions).concat(extra && contract ? extra(contract) : [])
    readonly property var ordered: P.rows(listed, contract ? contract.detail.sections : [])
    readonly property var reasons: P.reasons(listed)
    implicitHeight: col.implicitHeight + 2 * padding

    function roleAction(role) {
        const a = actions.find(x => x.role === role && x.enabled);
        if (a) contract.invoke(a.id, a.arg);
        return !!a;
    }
    function press(a) {
        idle.restart();
        if (!a.enabled) return;
        if (a.run) { a.run(); return; }
        if (contract.invoke(a.id, a.arg) && a.closes) host.closePopover();
    }
    // A look's optional property on a delegate (undefined when it doesn't declare it).
    function opt(o: var, key: string): var { return o ? o[key] : undefined; }
    // The body's own focus target (a slider), when the look asks to start there.
    function focusBody() {
        const t = core.opt(bodyLd.item, "focusTarget") ?? null;
        if (!t || !(bodyFirst && bodyFirst(contract))) return false;
        t.forceActiveFocus();
        return true;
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
    onContractChanged: if (active) idle.restart()

    function moveButtonFocus(step) {
        const list = [];
        for (let i = 0; i < buttons.count; i++) {
            const b = buttons.itemAt(i);
            if (b && b.activeFocusOnTab) list.push(b);
        }
        if (list.length === 0) return;
        let idx = list.findIndex(b => b.activeFocus);
        if (idx < 0) idx = step > 0 ? -1 : 0;
        const next = list[(idx + step + list.length) % list.length];
        if (next) next.forceActiveFocus();
    }

    onOrderedChanged: {
        const key = P.actionsKey(ordered);
        const same = key === actionsKey;
        actionsKey = key;
        // Focus in the body (a look's slider) stays there while the list is the same: a
        // slider's own `set` re-derives the contract on every step. `focus`, not activeFocus
        // (the window loses the keyboard briefly; see info()).
        if (same && bodyLd.focus) return;
        // Looked at again when it runs: an update while opening (scan results) queues this ahead
        // of onActiveChanged's focusBody(), and would then take the focus off the body. A new
        // list starts where the popover does, in the body if the look asks.
        if (active) Qt.callLater(() => {
            if (!core.active || (same && bodyLd.focus) || (!same && focusBody())) return;
            focusRow(P.focusAfter(ordered, same, focusIndex));
        });
    }
    onActiveChanged: {
        if (active) {
            idle.restart();
            Qt.callLater(() => { if (core.active && !focusBody()) focusRow(P.focusAfter(ordered, false, 0)); });
        } else {
            idle.stop();
        }
    }
    Component.onCompleted: {
        if (active) {
            idle.restart();
            Qt.callLater(() => { if (core.active && !focusBody()) focusRow(P.focusAfter(ordered, false, 0)); });
        }
    }

    // For the dump (tests, debugging): what has focus, whether that is in view, the scroll.
    // `focus`, not `activeFocus`: the window loses the keyboard for a moment whenever a new
    // keyboard appears (each wtype run in the tests), and gets the same item back after.
    function info() {
        const b = buttons.itemAt(focusIndex);
        const row = ordered[focusIndex];
        const focused = b && b.focus && row && row.action ? row.action : null;
        const y = b ? b.mapToItem(col, 0, 0).y : 0;
        const bp = bodyLd.mapToItem(null, 0, 0);
        const bs = core.opt(bodyLd.item, "scrollInfo") ?? null;
        return {
            contentHeight: col.implicitHeight, viewHeight: flick.height, scrollY: flick.contentY,
            scrollX: bs ? bs.scrollX ?? 0 : 0, contentWidth: bs ? bs.contentWidth ?? 0 : 0, viewWidth: bs ? bs.viewWidth ?? 0 : 0,
            bodyScroll: bs && bs.scrollY !== undefined ? bs : null,   // a list that scrolls inside the body
            // The body delegate's rect in window coordinates (tests: where a look put a slider).
            body: { x: bp.x, y: bp.y, width: bodyLd.width, height: bodyLd.height },
            focus: focused ? focused.id + (focused.arg !== undefined ? " " + JSON.stringify(focused.arg) : "") : "",
            focusInView: focused !== null && y >= flick.contentY && y + b.height <= flick.contentY + flick.height,
            // The look's body focus target (a slider) holds the focus (Stage 10e: bodyFirst).
            bodyFocus: !!(core.opt(bodyLd.item, "focusTarget") && core.opt(bodyLd.item, "focusTarget").focus),
            // What the body's own keyboard selection is on (the network plate's star).
            bodySelected: core.opt(core.opt(bodyLd.item, "focusTarget"), "selected") ?? "",
            bodyLabels: typeof core.opt(core.opt(bodyLd.item, "focusTarget"), "labels") === "function" ? bodyLd.item.focusTarget.labels() : [],
        };
    }

    Timer {
        id: idle
        interval: 30000
        onTriggered: core.host.closePopover()
    }

    Loader {
        id: frameLd
        anchors.fill: parent
        sourceComponent: core.frame
        property bool takesCtx: false     // decided once loaded (reading ctx in `when` would loop)
        onLoaded: takesCtx = core.opt(item, "ctx") !== undefined
        Binding { target: frameLd.item; property: "ctx"; value: ({ contract: core.contract }); when: frameLd.status === Loader.Ready && frameLd.takesCtx }
    }

    FocusScope {
        id: scope
        anchors.fill: parent
        focus: true
        opacity: core.contentOpacity
        Keys.onPressed: (e) => {
            idle.restart();
            if (e.key === Qt.Key_Escape) { core.host.closePopover(); e.accepted = true; }
            else if (e.key === Qt.Key_Up) {
                if (!core.roleAction("up")) {
                    if (buttons.count > 0) core.moveButtonFocus(-1);
                    else flick.contentY = Math.max(0, flick.contentY - 60);
                }
                e.accepted = true;
            }
            else if (e.key === Qt.Key_Down) {
                if (!core.roleAction("down")) {
                    if (buttons.count > 0) core.moveButtonFocus(1);
                    else flick.contentY = Math.min(Math.max(0, flick.contentHeight - flick.height), flick.contentY + 60);
                }
                e.accepted = true;
            }
        }

        Flickable {
            id: flick
            x: core.padding
            y: core.padding
            width: core.width - 2 * core.padding
            height: core.height - 2 * core.padding
            contentHeight: col.implicitHeight
            clip: true
            boundsBehavior: Flickable.StopAtBounds
            onContentYChanged: if (core.active) idle.restart()

            // A delegate with zero height (a body with nothing to show) takes no room or
            // spacing: Column skips zero-sized items, as it skips invisible ones.
            Column {
                id: col
                width: flick.width
                spacing: core.rowSpacing

                Loader {
                    id: headLd
                    width: col.width
                    active: core.contract !== null
                    sourceComponent: core.header
                    Binding { target: headLd.item; property: "ctx"; value: ({ contract: core.contract, width: col.width }); when: headLd.status === Loader.Ready }
                }
                Loader {
                    id: bodyLd
                    width: col.width
                    active: core.contract !== null
                    sourceComponent: core.body
                    Binding { target: bodyLd.item; property: "ctx"; value: ({ contract: core.contract, width: col.width, touch: () => idle.restart() }); when: bodyLd.status === Loader.Ready }
                }
                Flow {
                    width: col.width
                    spacing: core.buttonSpacing
                    Repeater {
                        id: buttons
                        model: core.ordered
                        // A button (the focus target is this Item), or a section header, full
                        // width, so it starts a row and its buttons flow after it.
                        Item {
                            id: btn
                            required property var modelData
                            required property int index
                            readonly property var action: modelData.action
                            readonly property var head: modelData.head
                            onActiveFocusChanged: if (activeFocus) { core.focusIndex = index; core.reveal(btn); }
                            width: head ? col.width : part.width
                            height: part.height
                            activeFocusOnTab: action !== null && action.enabled
                            Keys.onReturnPressed: if (btn.action) core.press(btn.action)
                            Keys.onEnterPressed: if (btn.action) core.press(btn.action)
                            Keys.onSpacePressed: if (btn.action) core.press(btn.action)
                            Loader {
                                id: part
                                sourceComponent: btn.head ? core.sectionHeader : core.button
                                Binding {
                                    target: part.item
                                    property: "ctx"
                                    value: btn.head ? { head: btn.head, index: btn.index, width: col.width, contract: core.contract } : {
                                        action: btn.action, label: btn.action.label, enabled: btn.action.enabled,
                                        focused: btn.activeFocus, pressed: mouse.pressed, reason: btn.action.reason ?? "",
                                        current: !btn.action.enabled && btn.action.reason === "current", width: col.width,
                                        contract: core.contract,
                                    }
                                }
                            }
                            MouseArea {
                                id: mouse
                                anchors.fill: parent
                                enabled: btn.action !== null
                                onClicked: if (btn.action) core.press(btn.action)
                            }
                        }
                    }
                }
                Loader {
                    id: footLd
                    width: col.width
                    active: core.reasons.length > 0
                    visible: active   // an unloaded Loader keeps its last height; hidden, Column skips it
                    sourceComponent: core.footer
                    Binding { target: footLd.item; property: "ctx"; value: ({ reasons: core.reasons, width: col.width, contract: core.contract }) }
                }
            }
        }
    }
}
