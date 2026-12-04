pragma ComponentBehavior: Bound

import QtQuick

// Debug LUKS passphrase dialog: plain text, all from the storage contract's detail.unlock.
// The view only (Stage 10d): the host (StorageUnlock.qml, common/SecretDialog) keeps the
// window, the keyboard and the field, drawn over `secretSlot`:
//   Enter: unlock     Esc: cancel     Tab: field → cancel → unlock
// A wrong passphrase clears the field and says so; the field stays focused.
Item {
    id: dlg
    required property var contract   // storage (view contract: no invoke)
    property var skin: null
    required property var ui
    required property var handle
    readonly property Item secretSlot: slot
    readonly property var secretStyle: ({ font: Qt.font({ pixelSize: 14 }), top: true })
    readonly property var u: contract.detail.unlock ?? { key: "", state: "", error: "" }
    readonly property var vol: (contract.detail.volumes ?? []).find(v => v.key === u.key) ?? null
    readonly property bool canSubmit: ui.canSubmit

    implicitWidth: 440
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
                    model: [{ id: "cancel", label: "Cancel (Esc)" }, { id: "submit", label: "Unlock (Enter)" }]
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
                text: "Unlocked volumes are mounted right away. Authentication, if UDisks2 asks for it, comes from your polkit agent."
                font.pixelSize: 10
                opacity: 0.6
                wrapMode: Text.Wrap
            }
        }
    }
}
