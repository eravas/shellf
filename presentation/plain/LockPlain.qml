pragma ComponentBehavior: Bound

import QtQuick

// Plain lock screen content (one per screen, inside WlSessionLockSurface). Behaviour is
// LockDebug's (Enter unlocks, Esc clears the field without touching PAM, Caps Lock shows
// an indicator, a wrong password clears and refocuses the field); the look comes from the
// skin's tokens. The time on every screen; the field and messages on the primary one only.
Rectangle {
    id: root
    required property var contract   // lock
    required property var clock
    required property var skin
    required property bool primary
    property var host: null          // LockScreen: plain never holds an unlock (no holdsUnlock)
    readonly property var t: skin.tokens
    readonly property var d: contract.detail
    readonly property bool wrong: contract.state === "wrong"
    color: t.colors.bar

    function submit() {
        if (!d.canSubmit || field.text === "") return;
        const s = field.text;
        field.text = "";
        contract.invoke("submit", { password: s });
    }
    readonly property string st: contract.state
    onStChanged: { field.text = ""; if (primary) field.forceActiveFocus(); }
    Component.onCompleted: if (primary) field.forceActiveFocus()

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
            border.width: field.activeFocus ? 2 : 1
            border.color: root.wrong || root.contract.state === "lockedOut" ? root.t.colors.critical
                : field.activeFocus ? root.t.colors.focus : root.t.colors.popoverBorder
            TextInput {
                id: field
                anchors.fill: parent
                anchors.leftMargin: root.t.spacing.buttonPadX
                anchors.rightMargin: root.t.spacing.buttonPadX
                verticalAlignment: TextInput.AlignVCenter
                focus: root.primary
                readOnly: !root.d.canSubmit
                echoMode: TextInput.Password
                color: root.t.colors.fg
                font.pixelSize: root.t.type.popoverTitle
                clip: true
                Keys.onReturnPressed: root.submit()
                Keys.onEnterPressed: root.submit()
                Keys.onEscapePressed: field.text = ""
                Keys.onPressed: (e) => {
                    if (e.key === Qt.Key_CapsLock) { root.contract.invoke("capsCheck", {}); return; }
                    if (e.text.length === 1 && e.text.toLowerCase() !== e.text.toUpperCase()) {
                        const on = (e.text !== e.text.toLowerCase()) !== !!(e.modifiers & Qt.ShiftModifier);
                        if ((on ? "on" : "off") !== root.d.caps) root.contract.invoke("caps", { on });
                    }
                }
            }
            Text {
                anchors.left: parent.left
                anchors.leftMargin: root.t.spacing.buttonPadX
                anchors.verticalCenter: parent.verticalCenter
                visible: field.text === ""
                text: root.d.prompt || (root.contract.state === "checking" ? "Checking…" : "Password")
                color: root.t.colors.dim
                font.pixelSize: root.t.type.popoverTitle
            }
            Rectangle {   // caps-lock indicator, inside the field's right end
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
