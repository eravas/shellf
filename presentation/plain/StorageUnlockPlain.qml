pragma ComponentBehavior: Bound

import QtQuick
import "../common"
import Quickshell
import Quickshell.Wayland

// Plain LUKS passphrase dialog. Behaviour is StorageUnlockDebug's (Enter unlocks, Esc
// cancels, Tab moves field → cancel → unlock, a wrong passphrase clears and refocuses the
// field); only the look differs, from the skin's tokens.
PanelWindow {
    FrameProbe { name: "storage-unlock" }   // frames rendered, for the idle test (FrameMeter)
    id: dlg
    required property var contract   // storage
    required property var skin
    readonly property var t: skin.tokens
    readonly property var u: contract.detail.unlock ?? { key: "", state: "", error: "" }
    readonly property var vol: (contract.detail.volumes ?? []).find(v => v.key === u.key) ?? null
    readonly property bool canSubmit: u.state === "prompt" || u.state === "retry"
    readonly property bool retry: u.state === "retry"

    implicitWidth: t.popover.dialogWidth
    implicitHeight: col.implicitHeight + 2 * t.spacing.popoverPadding
    exclusionMode: ExclusionMode.Ignore
    color: "transparent"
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
        color: dlg.t.colors.popover
        radius: dlg.t.radii.popover
        border.width: dlg.retry ? 2 : 1
        border.color: dlg.retry ? dlg.t.colors.critical : dlg.t.colors.popoverBorder
    }

    FocusScope {
        anchors.fill: parent
        focus: true
        Keys.onEscapePressed: dlg.cancel()

        Column {
            id: col
            x: dlg.t.spacing.popoverPadding
            y: dlg.t.spacing.popoverPadding
            width: dlg.implicitWidth - 2 * dlg.t.spacing.popoverPadding
            spacing: dlg.t.spacing.popoverGap

            Text {
                text: "Unlock encrypted volume"
                color: dlg.t.colors.fg
                font.pixelSize: dlg.t.type.popoverTitle
                font.bold: true
            }
            Text {
                width: col.width
                text: dlg.vol ? `${dlg.vol.label} · ${dlg.vol.sizeText} · LUKS` : dlg.u.key
                textFormat: Text.PlainText
                color: dlg.t.colors.dim
                font.pixelSize: dlg.t.type.popoverBody
                wrapMode: Text.Wrap
            }
            Text {
                width: col.width
                visible: dlg.retry
                text: `${dlg.u.error.charAt(0).toUpperCase()}${dlg.u.error.slice(1)}. Try again.`
                color: dlg.t.colors.critical
                font.pixelSize: dlg.t.type.popoverBody
                font.bold: true
                wrapMode: Text.Wrap
            }
            Rectangle {
                width: col.width
                height: dlg.t.popover.buttonHeight + 4
                radius: dlg.t.radii.button
                color: dlg.t.colors.field
                border.width: field.activeFocus ? 2 : 1
                border.color: dlg.retry ? dlg.t.colors.critical : field.activeFocus ? dlg.t.colors.focus : dlg.t.colors.popoverBorder
                TextInput {
                    id: field
                    anchors.fill: parent
                    anchors.leftMargin: dlg.t.spacing.buttonPadX
                    anchors.rightMargin: dlg.t.spacing.buttonPadX
                    verticalAlignment: TextInput.AlignVCenter
                    focus: true
                    activeFocusOnTab: true
                    readOnly: !dlg.canSubmit
                    echoMode: TextInput.Password
                    color: dlg.t.colors.fg
                    font.pixelSize: dlg.t.type.popoverBody
                    clip: true
                    Keys.onReturnPressed: dlg.submit()
                    Keys.onEnterPressed: dlg.submit()
                }
                Text {
                    anchors.left: parent.left
                    anchors.leftMargin: dlg.t.spacing.buttonPadX
                    anchors.verticalCenter: parent.verticalCenter
                    visible: field.text === ""
                    text: dlg.u.state === "checking" ? "Checking…" : "Passphrase"
                    color: dlg.t.colors.dim
                    font.pixelSize: dlg.t.type.popoverBody
                }
            }
            Row {
                spacing: dlg.t.spacing.buttonGap
                Repeater {
                    model: [{ id: "cancel", label: "Cancel" }, { id: "submit", label: "Unlock" }]
                    Rectangle {
                        id: btn
                        required property var modelData
                        readonly property bool enabled_: modelData.id === "cancel" || dlg.canSubmit
                        width: label.implicitWidth + 2 * dlg.t.spacing.buttonPadX
                        height: dlg.t.popover.buttonHeight
                        radius: dlg.t.radii.button
                        activeFocusOnTab: true
                        color: modelData.id === "submit" && enabled_ ? dlg.t.colors.focus : dlg.t.colors.button
                        border.width: activeFocus ? 2 : 0
                        border.color: dlg.t.colors.fg
                        function press() { if (btn.modelData.id === "cancel") dlg.cancel(); else dlg.submit(); }
                        Keys.onReturnPressed: press()
                        Keys.onEnterPressed: press()
                        Keys.onSpacePressed: press()
                        Text {
                            id: label
                            anchors.centerIn: parent
                            text: btn.modelData.label
                            color: btn.modelData.id === "submit" && btn.enabled_ ? dlg.t.colors.popover
                                : btn.enabled_ ? dlg.t.colors.buttonFg : dlg.t.colors.buttonDisabledFg
                            font.pixelSize: dlg.t.type.button
                            font.bold: btn.modelData.id === "submit"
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
                text: "Enter unlocks and mounts it, Esc cancels."
                color: dlg.t.colors.dim
                font.pixelSize: dlg.t.type.popoverDim
                wrapMode: Text.Wrap
            }
        }
    }
}
