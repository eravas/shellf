pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Effects
import Quickshell
import "skin.mjs" as S

// Plain polkit dialog: the view only (Stage 10d). The host (PolkitDialog.qml, common/
// SecretDialog) keeps the window, the keys (Enter authenticates, Esc cancels, Tab moves
// field → cancel → authenticate) and the password field, drawn over `secretSlot`; this
// draws the rest from the skin's tokens. API: common/SecretDialog.qml.
Item {
    id: dlg
    required property var contract   // polkit (view contract: no invoke)
    required property var skin
    required property var ui
    required property var handle
    readonly property var t: (skin && skin.tokens) || S.EMPTY_TOKENS
    readonly property var d: contract.detail
    readonly property bool canSubmit: ui.canSubmit
    readonly property bool retry: contract.state === "retry"
    readonly property Item secretSlot: fieldBox
    readonly property var secretStyle: ({ color: t.colors.fg, font: Qt.font({ pixelSize: t.type.popoverBody }), padX: t.spacing.buttonPadX })

    implicitWidth: t.popover.dialogWidth
    implicitHeight: col.implicitHeight + 2 * t.spacing.popoverPadding

    Rectangle {
        anchors.fill: parent
        color: dlg.t.colors.popover
        radius: dlg.t.radii.popover
        border.width: dlg.retry ? 2 : 1
        border.color: dlg.retry ? dlg.t.colors.critical : dlg.t.colors.popoverBorder
    }

    Item {
        anchors.fill: parent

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
                textFormat: Text.PlainText
                color: dlg.t.colors.fg
                font.pixelSize: dlg.t.type.popoverBody
                wrapMode: Text.Wrap
            }
            Text {
                width: col.width
                text: dlg.d.actionId
                textFormat: Text.PlainText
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
                textFormat: Text.PlainText
                color: dlg.d.infoIsError ? dlg.t.colors.critical : dlg.t.colors.warning
                font.pixelSize: dlg.t.type.popoverBody
                wrapMode: Text.Wrap
            }
            Rectangle {
                id: fieldBox
                width: col.width
                height: dlg.t.popover.buttonHeight + 4
                radius: dlg.t.radii.button
                color: dlg.t.colors.field
                border.width: dlg.ui.fieldFocused ? 2 : 1
                border.color: dlg.retry ? dlg.t.colors.critical : dlg.ui.fieldFocused ? dlg.t.colors.focus : dlg.t.colors.popoverBorder
                Text {   // the prompt as placeholder, or what is happening
                    anchors.left: parent.left
                    anchors.leftMargin: dlg.t.spacing.buttonPadX
                    anchors.verticalCenter: parent.verticalCenter
                    visible: dlg.ui.empty
                    text: dlg.contract.state === "checking" ? "Checking…" : dlg.contract.state === "waiting" ? "Starting…" : dlg.d.prompt
                    textFormat: Text.PlainText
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
                        color: modelData.id === "submit" && enabled_ ? dlg.t.colors.focus : dlg.t.colors.button
                        border.width: dlg.ui.focus === modelData.id ? 2 : 0
                        border.color: dlg.t.colors.fg
                        function press() { if (btn.modelData.id === "cancel") dlg.handle.cancel(); else dlg.handle.submit(); }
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
