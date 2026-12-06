pragma ComponentBehavior: Bound

import QtQuick
import "skin.mjs" as S

// Plain lock screen content (one per screen, inside WlSessionLockSurface). Behaviour is the
// host's (LockScreen.qml: Enter unlocks, Esc clears the field without touching PAM, Caps Lock
// shows an indicator, a wrong password clears and refocuses the field; the field itself is
// the host's, drawn over `secretSlot`); the look comes from the skin's tokens. The time on
// every screen; the field and messages on the primary one only.
Rectangle {
    id: root
    required property var contract   // lock
    required property var clock
    required property var skin
    required property bool primary
    property var hold: null          // LockScreen's hold handle: plain never holds an unlock
    required property var ui         // empty, fieldFocused
    readonly property Item secretSlot: slot
    readonly property var secretStyle: ({ color: t.colors.fg, font: Qt.font({ pixelSize: t.type.popoverTitle }) })
    readonly property var t: (skin && skin.tokens) || S.EMPTY_TOKENS
    readonly property var d: contract.detail
    readonly property bool wrong: contract.state === "wrong"
    color: t.colors.bar

    Column {
        anchors.centerIn: parent
        width: root.t.popover.dialogWidth
        spacing: root.t.spacing.popoverGap * 1.5

        Text {
            anchors.horizontalCenter: parent.horizontalCenter
            text: root.clock.label
            color: root.t.colors.fg
            font.pixelSize: root.t.type.time * 4
            font.bold: true
        }
        Text {
            anchors.horizontalCenter: parent.horizontalCenter
            text: root.clock.detail.dateText ?? ""
            color: root.t.colors.dim
            font.pixelSize: root.t.type.popoverTitle
        }
        Item { width: 1; height: root.t.spacing.popoverPadding; visible: root.primary }
        Rectangle {
            visible: root.primary
            width: parent.width
            height: root.t.popover.buttonHeight + 10
            radius: root.t.radii.button
            color: root.t.colors.field
            opacity: root.d.canSubmit ? 1 : 0.5
            border.width: root.ui.fieldFocused ? 2 : 1
            border.color: root.wrong || root.contract.state === "lockedOut" ? root.t.colors.critical
                : root.ui.fieldFocused ? root.t.colors.focus : root.t.colors.popoverBorder
            Item {
                id: slot
                anchors.fill: parent
                anchors.leftMargin: root.t.spacing.buttonPadX
                anchors.rightMargin: capsPill.visible ? capsPill.width + 2 * root.t.spacing.buttonGap : root.t.spacing.buttonPadX
            }
            Text {
                anchors.left: parent.left
                anchors.leftMargin: root.t.spacing.buttonPadX
                anchors.verticalCenter: parent.verticalCenter
                visible: root.ui.empty
                text: root.d.prompt || (root.contract.state === "checking" ? "Checking…" : "Password")
                color: root.t.colors.dim
                font.pixelSize: root.t.type.popoverTitle
            }
            Rectangle {   // caps-lock indicator, inside the field's right end
                id: capsPill
                visible: root.d.caps === "on"
                anchors.right: parent.right
                anchors.rightMargin: root.t.spacing.buttonGap
                anchors.verticalCenter: parent.verticalCenter
                width: capsText.implicitWidth + 2 * root.t.spacing.buttonGap
                height: parent.height - 12
                radius: root.t.radii.button
                color: root.t.colors.warning
                Text {
                    id: capsText
                    anchors.centerIn: parent
                    text: "Caps Lock"
                    color: root.t.colors.popover
                    font.pixelSize: root.t.type.popoverDim
                    font.bold: true
                }
            }
        }
        Text {
            visible: root.primary && root.wrong
            width: parent.width
            horizontalAlignment: Text.AlignHCenter
            text: `Wrong password. ${root.d.hint}`
            color: root.t.colors.critical
            font.pixelSize: root.t.type.popoverBody
            font.bold: true
            wrapMode: Text.Wrap
        }
        Text {
            visible: root.primary && text !== ""
            width: parent.width
            horizontalAlignment: Text.AlignHCenter
            text: root.d.lockoutText || root.d.error
            color: root.t.colors.critical
            font.pixelSize: root.t.type.popoverBody
            wrapMode: Text.Wrap
        }
        Text {
            visible: root.primary && text !== ""
            width: parent.width
            horizontalAlignment: Text.AlignHCenter
            text: root.d.message
            textFormat: Text.PlainText
            color: root.d.messageIsError ? root.t.colors.critical : root.t.colors.dim
            font.pixelSize: root.t.type.popoverDim
            wrapMode: Text.Wrap
        }
    }
}
