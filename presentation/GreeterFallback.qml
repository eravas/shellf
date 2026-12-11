pragma ComponentBehavior: Bound

import QtQuick
import "ui/defaultTokens.mjs" as D

// Standalone built-in fallback login view for greeter.qml when the brut skin fails to load
// or is disabled via SHELLF_GREETER_SKIN=fallback. Consumes only the greeter facade and ui.
Rectangle {
    id: fb
    required property var greeter
    required property var ui

    readonly property var col: D.DEFAULT_TOKENS.schemes.dark.color   // the built-in copy: works without the skin
    color: col.ground
    readonly property Item secretSlot: fbFieldSlot
    readonly property var secretStyle: ({ color: fb.col.ink, padX: 10 })
    readonly property var currentSession: (greeter.sessions && greeter.sessions.length > 0 && greeter.sessionIndex >= 0 && greeter.sessionIndex < greeter.sessions.length)
        ? greeter.sessions[greeter.sessionIndex] : null

    function focusUser() { fbUser.forceActiveFocus(); }
    function two(n) { return String(n).padStart(2, "0"); }

    readonly property string phase: greeter.phase
    onPhaseChanged: if (phase === "launching") Qt.callLater(() => greeter.transitionDone())

    Rectangle {
        anchors.centerIn: parent
        width: 400
        height: fbCol.implicitHeight + 36
        color: fb.col.surface
        border.width: 2
        border.color: fb.greeter.phase === "wrong" ? fb.col.accent : fb.greeter.phase === "error" ? fb.col.critical : fb.col.frame

        Column {
            id: fbCol
            x: 18; y: 18; width: parent.width - 36
            spacing: 10

            Text {
                color: fb.col.accent
                font.pixelSize: 11; font.bold: true
                text: `SHELLF GREETER · FALLBACK · ${fb.two(fb.greeter.hours)}:${fb.two(fb.greeter.minutes)}`
            }
            Rectangle {
                width: parent.width; height: 28
                color: fb.col.recess; border.width: 1; border.color: fb.col.frame
                Text {
                    anchors { left: parent.left; leftMargin: 10; verticalCenter: parent.verticalCenter }
                    color: fb.col.ink; font.pixelSize: 12
                    text: fb.currentSession ? `SESSION: ${fb.currentSession.name}` : "NO SESSION"
                }
                MouseArea {
                    anchors.fill: parent
                    enabled: fb.greeter.canSubmit
                    onClicked: fb.greeter.cycleSession()
                }
            }
            Rectangle {
                width: parent.width; height: 34
                color: fb.col.recess; border.width: 1; border.color: fbUser.activeFocus ? fb.col.accent : fb.col.frame
                TextInput {
                    id: fbUser
                    anchors { fill: parent; leftMargin: 10; rightMargin: 10 }
                    verticalAlignment: TextInput.AlignVCenter
                    clip: true; readOnly: !fb.greeter.canSubmit
                    color: fb.col.ink; font.pixelSize: 12
                    Component.onCompleted: text = fb.greeter.username
                    Connections {
                        target: fb.greeter
                        function onUsernameChanged() { if (fbUser.text !== fb.greeter.username) fbUser.text = fb.greeter.username; }
                    }
                    onTextEdited: fb.greeter.setUsername(text)
                    Keys.onPressed: (e) => {
                        if (e.key === Qt.Key_Return || e.key === Qt.Key_Enter || e.key === Qt.Key_Tab || e.key === Qt.Key_Backtab) {
                            fb.greeter.focusSecret(); e.accepted = true;
                        }
                    }
                }
            }
            Rectangle {
                width: parent.width; height: 34
                color: fb.col.recess; border.width: 1; border.color: fb.ui.fieldFocused ? fb.col.accent : fb.col.frame
                Item { id: fbFieldSlot; anchors.fill: parent }
                Text {
                    visible: fb.ui.empty
                    anchors { left: parent.left; leftMargin: 10; verticalCenter: parent.verticalCenter }
                    color: fb.col.inkMuted; font.pixelSize: 11
                    text: fb.greeter.prompt.toUpperCase()
                }
            }
            Text {
                visible: fb.greeter.message !== ""
                width: parent.width; wrapMode: Text.Wrap
                color: fb.greeter.messageIsError ? fb.col.critical : fb.col.inkMuted
                font.pixelSize: 11
                text: fb.greeter.message
            }
            Row {
                spacing: 8
                Rectangle {
                    width: 72; height: 24; color: fb.col.recess; border.width: 1; border.color: fb.col.frame
                    Text { anchors.centerIn: parent; color: fb.col.inkMuted; font.pixelSize: 10; text: fb.greeter.powerConfirm === "reboot" ? "CONFIRM?" : "REBOOT" }
                    MouseArea { anchors.fill: parent; onClicked: fb.greeter.powerAction("reboot") }
                }
                Rectangle {
                    width: 82; height: 24; color: fb.col.recess; border.width: 1; border.color: fb.col.frame
                    Text { anchors.centerIn: parent; color: fb.col.inkMuted; font.pixelSize: 10; text: fb.greeter.powerConfirm === "poweroff" ? "CONFIRM?" : "POWEROFF" }
                    MouseArea { anchors.fill: parent; onClicked: fb.greeter.powerAction("poweroff") }
                }
                Rectangle {
                    visible: !fb.greeter.available
                    width: 56; height: 24; color: fb.col.recess; border.width: 1; border.color: fb.col.frame
                    Text { anchors.centerIn: parent; color: fb.col.ink; font.pixelSize: 10; text: "QUIT" }
                    MouseArea { anchors.fill: parent; onClicked: fb.greeter.quitPreview() }
                }
            }
        }
    }
}
