pragma ComponentBehavior: Bound

import QtQuick
import "skin.mjs" as S

// Plain LUKS passphrase dialog: the view only (Stage 10d). The host (StorageUnlock.qml,
// common/SecretDialog) keeps the window, the keys (Enter unlocks, Esc cancels, Tab moves
// field → cancel → unlock) and the passphrase field, drawn over `secretSlot`; this draws the
// rest from the skin's tokens. API: common/SecretDialog.qml.
Item {
    id: dlg
    required property var contract   // storage (view contract: no invoke)
    required property var skin
    required property var ui
    required property var handle
    readonly property var t: (skin && skin.tokens) || S.EMPTY_TOKENS
    readonly property var u: contract.detail.unlock ?? { key: "", state: "", error: "" }
    readonly property var vol: (contract.detail.volumes ?? []).find(v => v.key === u.key) ?? null
    readonly property bool canSubmit: ui.canSubmit
    readonly property bool retry: u.state === "retry"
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
                id: fieldBox
                width: col.width
                height: dlg.t.popover.buttonHeight + 4
                radius: dlg.t.radii.button
                color: dlg.t.colors.field
                border.width: dlg.ui.fieldFocused ? 2 : 1
                border.color: dlg.retry ? dlg.t.colors.critical : dlg.ui.fieldFocused ? dlg.t.colors.focus : dlg.t.colors.popoverBorder
                Text {
                    anchors.left: parent.left
                    anchors.leftMargin: dlg.t.spacing.buttonPadX
                    anchors.verticalCenter: parent.verticalCenter
                    visible: dlg.ui.empty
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
                text: "Enter unlocks and mounts it, Esc cancels."
                color: dlg.t.colors.dim
                font.pixelSize: dlg.t.type.popoverDim
                wrapMode: Text.Wrap
            }
        }
    }
}
