pragma ComponentBehavior: Bound

import QtQuick
import Quickshell
import Quickshell.Wayland

// The host of a dialog that asks for a secret (polkit dialog and storage unlock).
// Keeps the window (Overlay, centred by compositor, exclusive keyboard), keys, secret field,
// and invoke; the view (`viewUrl`) only draws.
// Keys:
//   Enter in the field, or on submit button: submit     Esc: cancel
//   Tab / Shift+Tab: field -> cancel -> submit -> field  Space on a button: press it
PanelWindow {
    id: win
    required property url viewUrl
    required property string ns        // layer namespace
    required property string probeName // FrameProbe name
    required property var viewContract
    required property bool canSubmit
    required property bool echo
    required property string resetKey
    property bool allowEmpty: true
    required property color surfaceColor
    signal submitText(string text)
    signal cancelled()

    readonly property var view: viewLoader.status === Loader.Ready ? viewLoader.item : null

    implicitWidth: Math.max(1, viewLoader.implicitWidth)
    implicitHeight: Math.max(1, viewLoader.implicitHeight)
    exclusionMode: ExclusionMode.Ignore
    color: surfaceColor
    WlrLayershell.namespace: ns
    WlrLayershell.layer: WlrLayer.Overlay
    WlrLayershell.keyboardFocus: WlrKeyboardFocus.Exclusive

    FrameProbe { name: win.probeName }

    QtObject {
        id: ui
        property string focus: "field"
        readonly property bool canSubmit: win.canSubmit
        readonly property bool empty: field.empty
        readonly property bool fieldFocused: field.activeFocus
    }
    QtObject {
        id: handle
        function cancel() { win.cancel(); }
        function submit() { win.submit(); }
    }

    function submit() {
        if (!canSubmit || (!allowEmpty && field.empty)) return;
        submitText(field.take());
    }
    function cancel() { cancelled(); }
    readonly property var order: ["field", "cancel", "submit"]
    function focusOn(name) {
        ui.focus = name;
        if (name === "field") field.forceActiveFocus();
        else keys.forceActiveFocus();
    }
    function step(forward) {
        const list = win.canSubmit ? order : ["field", "cancel"];
        const i = list.indexOf(ui.focus);
        focusOn(list[(i < 0 ? 0 : i + (forward ? 1 : list.length - 1)) % list.length]);
    }
    property bool pendingReset: false
    onResetKeyChanged: {
        if (canSubmit) { pendingReset = false; field.text = ""; focusOn("field"); }
        else pendingReset = true;
    }
    onCanSubmitChanged: {
        if (canSubmit && pendingReset) { pendingReset = false; field.text = ""; focusOn("field"); }
    }
    Component.onCompleted: focusOn("field")

    Loader {
        id: viewLoader
        anchors.fill: parent
        Component.onCompleted: setSource(win.viewUrl, { contract: win.viewContract, ui, handle })
    }

    Item {
        id: keys
        Keys.onPressed: (e) => {
            if (e.key === Qt.Key_Escape) win.cancel();
            else if (e.key === Qt.Key_Tab) win.step(true);
            else if (e.key === Qt.Key_Backtab) win.step(false);
            else if (e.key === Qt.Key_Return || e.key === Qt.Key_Enter || e.key === Qt.Key_Space) {
                if (ui.focus === "cancel") win.cancel(); else win.submit();
            } else return;
            e.accepted = true;
        }
    }

    SecretField {
        id: field
        slot: win.view ? win.view.secretSlot ?? null : null
        style: win.view ? win.view.secretStyle ?? ({}) : ({})
        secret: !win.echo
        readOnly: !win.canSubmit
        onSubmitted: win.submit()
        onEscaped: win.cancel()
        onTabbed: (forward) => win.focusOn(forward ? "cancel" : (win.canSubmit ? "submit" : "cancel"))
        onActiveFocusChanged: if (activeFocus) ui.focus = "field"
    }
}
