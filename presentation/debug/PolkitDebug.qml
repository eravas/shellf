pragma ComponentBehavior: Bound

import QtQuick

// Debug polkit dialog: plain text, everything the contract says. The view only (Stage 10d):
// the host (PolkitDialog.qml, common/SecretDialog) keeps the window, the keyboard and the
// password field, drawn over `secretSlot`:
//   Enter: authenticate     Esc: cancel     Tab: field → cancel → authenticate
// A wrong password clears the field and shows the retry line; the field stays focused.
Item {
    id: dlg
    required property var contract   // polkit (view contract: no invoke)
    property var skin: null
    required property var ui
    required property var handle
    readonly property Item secretSlot: slot
    readonly property var secretStyle: ({ font: Qt.font({ pixelSize: 14 }), top: true })
    readonly property var d: contract.detail
    readonly property bool canSubmit: ui.canSubmit

    implicitWidth: 460
    implicitHeight: col.implicitHeight + 24

    Rectangle {
        anchors.fill: parent
        color: "white"
        border.width: 2
        border.color: "black"
    }

    Item {
        anchors.fill: parent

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
                textFormat: Text.PlainText
                font.pixelSize: 13
                wrapMode: Text.Wrap
            }
            Text {
                width: col.width
                text: `action: ${dlg.d.actionId}`
                textFormat: Text.PlainText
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
                textFormat: Text.PlainText
                font.pixelSize: 12
                color: dlg.d.infoIsError ? "#b00000" : "black"
                wrapMode: Text.Wrap
            }
            Text {
                text: dlg.contract.state === "checking" ? "checking…" : dlg.contract.state === "waiting" ? "starting…" : dlg.d.prompt
                textFormat: Text.PlainText
                font.pixelSize: 12
            }
            Rectangle {
                width: col.width
                height: 30
                border.width: dlg.ui.fieldFocused ? 3 : 1
                border.color: "black"
                opacity: dlg.canSubmit ? 1 : 0.5
                Item {
                    id: slot
                    anchors.fill: parent
                    anchors.margins: 6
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
                        border.width: dlg.ui.focus === modelData.id ? 3 : 1
                        border.color: "black"
                        opacity: modelData.id === "cancel" || dlg.canSubmit ? 1 : 0.4
                        function press() { if (btn.modelData.id === "cancel") dlg.handle.cancel(); else dlg.handle.submit(); }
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
