pragma ComponentBehavior: Bound

import QtQuick
import "../common"
import QtQuick.Effects
import Quickshell
import Quickshell.Wayland

// Plain polkit dialog. Behaviour is PolkitDebug's (Enter authenticates, Esc cancels, Tab
// moves field → cancel → authenticate, a wrong password clears and refocuses the field);
// only the look differs, from the skin's tokens.
PanelWindow {
    FrameProbe { name: "polkit" }   // frames rendered, for the idle test (FrameMeter)
    id: dlg
    required property var contract   // polkit
    required property var skin
    readonly property var t: skin.tokens
    readonly property var d: contract.detail
    readonly property bool canSubmit: contract.state === "prompt" || contract.state === "retry"
    readonly property bool retry: contract.state === "retry"

    implicitWidth: t.popover.dialogWidth
    implicitHeight: col.implicitHeight + 2 * t.spacing.popoverPadding
    exclusionMode: ExclusionMode.Ignore
    color: "transparent"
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

    Connections {
        target: dlg.contract
        function onStateChanged() {
            if (dlg.canSubmit) { field.text = ""; field.forceActiveFocus(); }
        }
    }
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

            Row {
                spacing: dlg.t.spacing.popoverGap
                Item {
                    width: dlg.t.icon.popover
                    height: dlg.t.icon.popover
                    visible: Quickshell.hasThemeIcon("dialog-password-symbolic")
                    Image {
                        id: lock
                        anchors.fill: parent
                        sourceSize: Qt.size(dlg.t.icon.popover, dlg.t.icon.popover)
                        source: parent.visible ? Quickshell.iconPath("dialog-password-symbolic") : ""
                        visible: false
                    }
                    MultiEffect {
                        anchors.fill: lock
                        source: lock
                        brightness: 1.0
                        colorization: 1.0
                        colorizationColor: dlg.retry ? dlg.t.colors.critical : dlg.t.colors.notice
                    }
                }
                Text {
                    text: "Authentication required"
                    color: dlg.t.colors.fg
                    font.pixelSize: dlg.t.type.popoverTitle
                    font.bold: true
                }
            }
            Text {
                width: col.width
                text: dlg.d.message || "(no message)"
                color: dlg.t.colors.fg
                font.pixelSize: dlg.t.type.popoverBody
                wrapMode: Text.Wrap
            }
            Text {
                width: col.width
                text: dlg.d.actionId
                color: dlg.t.colors.dim
                font.pixelSize: dlg.t.type.popoverDim
                wrapMode: Text.WrapAnywhere
            }
            Text {
                width: col.width
                visible: dlg.retry
                text: dlg.d.failures > 1 ? `Wrong password (${dlg.d.failures} tries). Try again.` : "Wrong password. Try again."
                color: dlg.t.colors.critical
                font.pixelSize: dlg.t.type.popoverBody
                font.bold: true
            }
            Text {
                width: col.width
                visible: text !== ""
                text: dlg.d.info
                color: dlg.d.infoIsError ? dlg.t.colors.critical : dlg.t.colors.warning
                font.pixelSize: dlg.t.type.popoverBody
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
                    echoMode: dlg.d.echo ? TextInput.Normal : TextInput.Password
                    color: dlg.t.colors.fg
                    font.pixelSize: dlg.t.type.popoverBody
                    clip: true
                    Keys.onReturnPressed: dlg.submit()
                    Keys.onEnterPressed: dlg.submit()
                }
                Text {   // the prompt as placeholder, or what is happening
                    anchors.left: parent.left
                    anchors.leftMargin: dlg.t.spacing.buttonPadX
                    anchors.verticalCenter: parent.verticalCenter
                    visible: field.text === ""
                    text: dlg.contract.state === "checking" ? "Checking…" : dlg.contract.state === "waiting" ? "Starting…" : dlg.d.prompt
                    color: dlg.t.colors.dim
                    font.pixelSize: dlg.t.type.popoverBody
                }
            }
            Row {
                spacing: dlg.t.spacing.buttonGap
                Repeater {
                    model: [{ id: "cancel", label: "Cancel" }, { id: "submit", label: "Authenticate" }]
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
                text: `Enter authenticates, Esc cancels. Cancelled automatically after ${Math.round(dlg.d.timeoutMs / 1000)} s.`
                color: dlg.t.colors.dim
                font.pixelSize: dlg.t.type.popoverDim
                wrapMode: Text.Wrap
            }
        }
    }
}
