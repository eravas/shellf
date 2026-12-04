pragma ComponentBehavior: Bound

import QtQuick
import "../common"
import Quickshell
import Quickshell.Wayland

// Debug LUKS passphrase dialog: plain text, all from the storage contract's detail.unlock.
// Shown while a prompt is open (StorageUnlock.qml decides). Keyboard first: it takes the
// keyboard (Exclusive) and the field has focus.
//   Enter: unlock     Esc: cancel     Tab: field → cancel → unlock
// A wrong passphrase clears the field and says so; the field stays focused.
PanelWindow {
    FrameProbe { name: "storage-unlock" }   // frames rendered, for the idle test (FrameMeter)
    id: dlg
    required property var contract   // storage
    readonly property var u: contract.detail.unlock ?? { key: "", state: "", error: "" }
    readonly property var vol: (contract.detail.volumes ?? []).find(v => v.key === u.key) ?? null
    readonly property bool canSubmit: u.state === "prompt" || u.state === "retry"

    implicitWidth: 440
    implicitHeight: col.implicitHeight + 24
    exclusionMode: ExclusionMode.Ignore
    color: "white"
    WlrLayershell.namespace: "shellf-unlock"
    WlrLayershell.layer: WlrLayer.Overlay
    WlrLayershell.keyboardFocus: WlrKeyboardFocus.Exclusive

    function submit() {
        if (!canSubmit || field.text === "") return;
        const text = field.text;
        field.text = "";
        contract.invoke("unlockSubmit", { key: u.key, passphrase: text });
    }
    function cancel() { contract.invoke("unlockCancel", { key: u.key }); }

    // Clear and refocus only when the prompt's state changes (a retry), not on every new
    // `u` object: the contract re-derives on any storage change, e.g. while you type.
    readonly property string promptState: u.state
    onPromptStateChanged: if (canSubmit) { field.text = ""; field.forceActiveFocus(); }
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
                text: "Unlock encrypted volume (LUKS)"
                font.pixelSize: 16
                font.bold: true
            }
            Text {
                width: col.width
                text: dlg.vol ? `${dlg.vol.label} · ${dlg.vol.sizeText} · ${dlg.vol.device}` : dlg.u.key
                textFormat: Text.PlainText
                font.pixelSize: 13
                wrapMode: Text.Wrap
            }
            Text {
                width: col.width
                visible: dlg.u.state === "retry"
                text: `${dlg.u.error.toUpperCase()}. Try again.`
                font.pixelSize: 14
                font.bold: true
                color: "#b00000"
                wrapMode: Text.Wrap
            }
            Text {
                text: dlg.u.state === "checking" ? "checking…" : "Passphrase:"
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
                    echoMode: TextInput.Password
                    font.pixelSize: 14
                    clip: true
                    Keys.onReturnPressed: dlg.submit()
                    Keys.onEnterPressed: dlg.submit()
                }
            }
            Row {
                spacing: 6
                Repeater {
                    model: [{ id: "cancel", label: "Cancel (Esc)" }, { id: "submit", label: "Unlock (Enter)" }]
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
                text: "Unlocked volumes are mounted right away. Authentication, if UDisks2 asks for it, comes from your polkit agent."
                font.pixelSize: 10
                opacity: 0.6
                wrapMode: Text.Wrap
            }
        }
    }
}
