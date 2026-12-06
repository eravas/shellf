pragma ComponentBehavior: Bound

import QtQuick
import Quickshell
import Quickshell.Wayland

// The host of a dialog that asks for a secret (Stage 10d: the polkit dialog and the storage
// unlock). It keeps the window (Overlay, centred by the compositor, exclusive keyboard), the
// keys, the secret field and every invoke; the view (SurfaceView: the skin's, plain's or
// debug's) only draws. Keys, as before the split:
//   Enter in the field, or on the submit button: submit     Esc: cancel
//   Tab / Shift+Tab: field → cancel → submit → field         Space on a button: press it
// A new prompt or a retry (`resetKey` changes) empties the field and focuses it.
//
// View API (each view's root is an Item; its implicit size is the window's):
//   contract  the host's view contract: state, level, label, detail; no invoke
//   skin      the skin's data object (null for debug)
//   ui        focus ("field" | "cancel" | "submit"), canSubmit, empty, fieldFocused
//   handle    cancel(), submit(): what the view's buttons call (submit sends the field)
//   secretSlot   (the view sets it) the Item the field is drawn over; the view draws its
//                background and border, the host the text
//   secretStyle  (the view sets it) { color, font, padX, selectionColor, top } (SecretField)
PanelWindow {
    id: win
    required property var entry        // SkinHost.windows[...]
    required property string mode
    required property url debugUrl
    required property string ns        // layer namespace
    required property string probeName // FrameProbe name
    required property var viewContract
    required property bool canSubmit
    required property bool echo
    required property string resetKey
    property bool allowEmpty: true
    // The window's own colour: transparent, the view draws its ground (common/ has no colours).
    required property color surfaceColor
    signal submitText(string text)
    signal cancelled()

    readonly property var view: sv.view
    readonly property alias loaded: sv.loaded
    readonly property alias reason: sv.reason

    implicitWidth: Math.max(1, sv.implicitWidth)
    implicitHeight: Math.max(1, sv.implicitHeight)
    exclusionMode: ExclusionMode.Ignore
    color: surfaceColor
    WlrLayershell.namespace: ns
    WlrLayershell.layer: WlrLayer.Overlay
    WlrLayershell.keyboardFocus: WlrKeyboardFocus.Exclusive

    FrameProbe { name: win.probeName }   // frames rendered, for the idle test (FrameMeter)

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

    SurfaceView {
        id: sv
        anchors.fill: parent
        entry: win.entry
        mode: win.mode
        debugUrl: win.debugUrl
        props: ({ contract: win.viewContract, ui, handle })
    }

    // Focus on a button: the host's, not the view's.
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
        slot: sv.view ? sv.view.secretSlot ?? null : null
        style: sv.view ? sv.view.secretStyle ?? ({}) : ({})
        secret: !win.echo
        readOnly: !win.canSubmit
        onSubmitted: win.submit()
        onEscaped: win.cancel()
        onTabbed: (forward) => win.focusOn(forward ? "cancel" : (win.canSubmit ? "submit" : "cancel"))
        onActiveFocusChanged: if (activeFocus) ui.focus = "field"
    }
}
