pragma ComponentBehavior: Bound

import QtQuick
import "../common"
import Quickshell
import Quickshell.Wayland

// Debug polkit dialog: plain text, everything the contract says. Shown while a request is
// open (PolkitDialog.qml decides). Keyboard first: it takes the keyboard (Exclusive) and
// the password field has focus.
//   Enter: authenticate     Esc: cancel     Tab: field → cancel → authenticate
// A wrong password clears the field and shows the retry line; the field stays focused.
PanelWindow {
    FrameProbe { name: "polkit" }   // frames rendered, for the idle test (FrameMeter)
    id: dlg
    required property var contract   // polkit
    readonly property var d: contract.detail
    readonly property bool canSubmit: contract.state === "prompt" || contract.state === "retry"

    // No anchors: the compositor centres the surface.
    implicitWidth: 460
    implicitHeight: col.implicitHeight + 24
    exclusionMode: ExclusionMode.Ignore
    color: "white"
    WlrLayershell.namespace: "shellf-polkit"
    WlrLayershell.layer: WlrLayer.Overlay
    WlrLayershell.keyboardFocus: WlrKeyboardFocus.Exclusive

    function submit() {
        if (!canSubmit) return;
        const text = field.text;
        field.text = "";
        contract.invoke("submit", { response: text });
    }
    function cancel() { contract.invoke("cancel", {}); }

    // A new attempt (retry) or a new prompt: empty field, focused.
    Connections {
        target: dlg.contract
        function onStateChanged() {
            if (dlg.canSubmit) { field.text = ""; field.forceActiveFocus(); }
        }
    }
    Component.onCompleted: field.forceActiveFocus()

    Rectangle {
        anchors.fill: parent
        color: "transparent"
        border.width: 2
        border.color: "black"
    }

    FocusScope {
        anchors.fill: parent
        focus: true
        Keys.onEscapePressed: dlg.cancel()

        Column {
            id: col
            x: 12
            y: 12
            width: dlg.implicitWidth - 24
            spacing: 6

            Text {
                text: "Authentication required"
                font.pixelSize: 16
                font.bold: true
            }
            Text {
                width: col.width
                text: dlg.d.message || "(no message)"
                font.pixelSize: 13
                wrapMode: Text.Wrap
            }
            Text {
                width: col.width
                text: `action: ${dlg.d.actionId}`
                font.pixelSize: 11
                wrapMode: Text.WrapAnywhere
                opacity: 0.7
            }
            Text {   // the retry state, impossible to miss
                width: col.width
                visible: dlg.contract.state === "retry"
                text: `WRONG PASSWORD (${dlg.d.failures}×). Try again.`
                font.pixelSize: 14
                font.bold: true
                color: "#b00000"
            }
            Text {   // what PAM says (e.g. "The account is locked due to 3 failed logins.")
                width: col.width
                visible: text !== ""
                text: dlg.d.info
                font.pixelSize: 12
                color: dlg.d.infoIsError ? "#b00000" : "black"
                wrapMode: Text.Wrap
            }
            Text {
                text: dlg.contract.state === "checking" ? "checking…" : dlg.contract.state === "waiting" ? "starting…" : dlg.d.prompt
                font.pixelSize: 12
            }
            Rectangle {
                width: col.width
                height: 30
                border.width: field.activeFocus ? 3 : 1
                border.color: "black"
                opacity: dlg.canSubmit ? 1 : 0.5
                TextInput {
                    id: field
                    anchors.fill: parent
                    anchors.margins: 6
                    focus: true
                    activeFocusOnTab: true
                    readOnly: !dlg.canSubmit
                    echoMode: dlg.d.echo ? TextInput.Normal : TextInput.Password
                    font.pixelSize: 14
                    clip: true
                    Keys.onReturnPressed: dlg.submit()
                    Keys.onEnterPressed: dlg.submit()
                }
            }
            Row {
                spacing: 6
                Repeater {
                    model: [{ id: "cancel", label: "Cancel (Esc)" }, { id: "submit", label: "Authenticate (Enter)" }]
                    Rectangle {
                        id: btn
                        required property var modelData
                        width: t.implicitWidth + 16
                        height: 26
                        activeFocusOnTab: true
                        border.width: activeFocus ? 3 : 1
                        border.color: "black"
                        opacity: modelData.id === "cancel" || dlg.canSubmit ? 1 : 0.4
                        function press() { if (btn.modelData.id === "cancel") dlg.cancel(); else dlg.submit(); }
                        Keys.onReturnPressed: press()
                        Keys.onEnterPressed: press()
                        Keys.onSpacePressed: press()
                        Text {
                            id: t
                            anchors.centerIn: parent
                            text: btn.modelData.label
                            font.pixelSize: 13
                        }
                        MouseArea {
                            anchors.fill: parent
                            onClicked: btn.press()
                        }
                    }
                }
            }
            Text {
                width: col.width
                text: `Cancelled automatically after ${Math.round(dlg.d.timeoutMs / 1000)} s without an answer.`
                font.pixelSize: 10
                opacity: 0.6
                wrapMode: Text.Wrap
            }
        }
    }
}
