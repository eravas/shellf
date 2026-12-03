pragma ComponentBehavior: Bound

import QtQuick

// Debug lock screen content (one per screen, inside WlSessionLockSurface). Plain text, all
// from the lock and clock contracts. The primary screen has the field:
//   type the password, Enter: unlock (PAM runs only now)   Esc: clear the field (no PAM)
//   Caps Lock: indicator (checked with the compositor where it can; else inferred)
Rectangle {
    id: root
    required property var contract   // lock
    required property var clock
    required property bool primary
    readonly property var d: contract.detail
    color: "white"

    function submit() {
        if (!d.canSubmit || field.text === "") return;
        const t = field.text;
        field.text = "";
        contract.invoke("submit", { password: t });
    }
    // The model's state changes (wrong, lockout over …): an empty, focused field.
    readonly property string st: contract.state
    onStChanged: { field.text = ""; if (primary) field.forceActiveFocus(); }
    Component.onCompleted: if (primary) field.forceActiveFocus()

    Column {
        anchors.centerIn: parent
        width: 420
        spacing: 8

        Text {
            anchors.horizontalCenter: parent.horizontalCenter
            text: root.clock.label
            font.pixelSize: 64
            font.bold: true
        }
        Text {
            anchors.horizontalCenter: parent.horizontalCenter
            text: root.clock.detail.dateText ?? ""
            font.pixelSize: 16
        }
        Text {
            visible: root.primary
            text: root.d.prompt || (root.contract.state === "checking" ? "checking…" : "Password:")
            font.pixelSize: 13
        }
        Rectangle {
            visible: root.primary
            width: parent.width
            height: 34
            border.width: field.activeFocus ? 3 : 1
            border.color: "black"
            opacity: root.d.canSubmit ? 1 : 0.4
            TextInput {
                id: field
                anchors.fill: parent
                anchors.margins: 7
                focus: root.primary
                readOnly: !root.d.canSubmit
                echoMode: TextInput.Password
                font.pixelSize: 16
                clip: true
                Keys.onReturnPressed: root.submit()
                Keys.onEnterPressed: root.submit()
                Keys.onEscapePressed: field.text = ""
                Keys.onPressed: (e) => {
                    if (e.key === Qt.Key_CapsLock) { root.contract.invoke("capsCheck", {}); return; }
                    // A letter tells the caps state: upper without Shift, or lower with it.
                    if (e.text.length === 1 && e.text.toLowerCase() !== e.text.toUpperCase()) {
                        const on = (e.text !== e.text.toLowerCase()) !== !!(e.modifiers & Qt.ShiftModifier);
                        if ((on ? "on" : "off") !== root.d.caps) root.contract.invoke("caps", { on });
                    }
                }
            }
        }
        Text {
            visible: root.primary && root.d.caps === "on"
            text: "CAPS LOCK IS ON"
            font.pixelSize: 13
            font.bold: true
        }
        Text {
            visible: root.primary && root.contract.state === "wrong"
            width: parent.width
            text: `WRONG PASSWORD. ${root.d.hint}`
            color: "#b00000"
            font.pixelSize: 14
            font.bold: true
            wrapMode: Text.Wrap
        }
        Text {
            visible: root.primary && text !== ""
            width: parent.width
            text: root.d.lockoutText || root.d.error
            color: "#b00000"
            font.pixelSize: 13
            wrapMode: Text.Wrap
        }
        Text {   // PAM's own words (e.g. faillock's "The account is locked …")
            visible: root.primary && text !== ""
            width: parent.width
            text: root.d.message
            textFormat: Text.PlainText
            color: root.d.messageIsError ? "#b00000" : "black"
            font.pixelSize: 12
            wrapMode: Text.Wrap
        }
        Text {
            visible: root.primary
            text: "Enter unlocks · Esc clears"
            font.pixelSize: 10
            opacity: 0.6
        }
    }
}
