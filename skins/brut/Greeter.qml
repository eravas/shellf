pragma ComponentBehavior: Bound

import QtQuick

// brut's greetd login screen (Phase 5). Shares brut's tokens, clock monolith, and pass plate
// language with Lock.qml, layered over the contract-free GreeterScene backdrop. Password entry
// stays in the host's SecretField over `secretSlot`; pre-login close animation notifies
// `greeter.transitionDone()` before the host invokes Greetd.launch().
Item {
    id: root
    required property var greeter
    required property var ui

    readonly property var tk: Tokens.ok ? Tokens.t : null
    readonly property var sp: tk ? tk.space.lock : null
    readonly property var dlg: tk ? tk.space.dialog : null
    readonly property var c: tk ? tk.color : null
    readonly property string phase: greeter.phase
    readonly property bool wrong: phase === "wrong"
    readonly property bool failed: phase === "error"
    readonly property bool busy: phase === "authenticating" || phase === "launching"
    readonly property Item secretSlot: fieldSlot
    readonly property var secretStyle: ({
        color: c ? c.panelInk : "transparent",
        font: Qt.font({ family: Tokens.family("ui"), pixelSize: tk ? tk.type.size.panelBody : 0 }),
        padX: dlg ? dlg.fieldPadX : 0,
    })

    function two(n) { return n === undefined || n === null ? "--" : String(n).padStart(2, "0"); }   // token-lint: allow (two digits)
    function focusUser() { userInput.forceActiveFocus(); }

    readonly property var currentSession: (greeter.sessions && greeter.sessions.length > 0 && greeter.sessionIndex >= 0 && greeter.sessionIndex < greeter.sessions.length)
        ? greeter.sessions[greeter.sessionIndex] : null

    function syncPhase() {
        if (phase === "launching") {
            if (tk && tk.motion.close.shrinkMs > 0) {
                exitAnim.restart();
            } else {
                Qt.callLater(() => root.greeter.transitionDone());
            }
        } else {
            exitAnim.stop();
            contentCol.opacity = 1;
        }
    }
    onPhaseChanged: syncPhase()
    Component.onCompleted: syncPhase()

    GreeterScene {
        anchors.fill: parent
        hours: root.greeter.hours
        minutes: root.greeter.minutes
        phase: root.phase
        backgroundImage: root.greeter.backgroundImage
    }

    Column {
        id: contentCol
        anchors.centerIn: parent
        width: root.sp ? root.sp.plateWidth : 0
        spacing: root.sp ? root.sp.gap : 0

        NumberAnimation on opacity {
            id: exitAnim
            running: false
            from: 1
            to: 0
            duration: root.tk ? root.tk.motion.close.shrinkMs : 0
            easing.type: root.tk ? Easing.BezierSpline : Easing.Linear   // token-lint: allow (curve from tokens.json)
            easing.bezierCurve: root.tk ? root.tk.motion.close.curve.concat([1, 1]) : []
            onFinished: root.greeter.transitionDone()
        }

        // ---- clock monolith
        Plate {
            width: parent.width
            code: root.tk ? root.tk.codes.greeter : null
            color: root.c ? root.c.clock : "transparent"
            stripColor: root.c ? root.c.clockStrip : "transparent"
            stripInk: root.c ? root.c.clockStripInk : "transparent"
            stripIdx: root.c ? root.c.clockStripIdx : "transparent"
            barcode: "barcodeClock"
            Column {
                width: parent.width
                topPadding: root.sp ? root.sp.pad : 0
                bottomPadding: topPadding
                leftPadding: topPadding
                rightPadding: topPadding
                spacing: root.sp ? root.sp.gap : 0
                BText {
                    anchors.horizontalCenter: parent.horizontalCenter
                    role: "display"; size: "lockTime"; weight: "regular"
                    lineHeightToken: "clockTime"
                    color: root.c ? root.c.clockInk : "transparent"
                    text: `${root.two(root.greeter.hours)}:${root.two(root.greeter.minutes)}`
                }
                Rectangle {
                    width: parent.width - parent.leftPadding - parent.rightPadding
                    height: root.tk ? root.tk.border.divider : 0
                    color: root.c ? root.c.clockDivider : "transparent"
                }
                BText {
                    anchors.horizontalCenter: parent.horizontalCenter
                    role: "mono"; size: "lockDate"; weight: "semibold"; spacing: "clockDate"
                    color: root.c ? root.c.clockAccent : "transparent"
                    text: root.greeter.dateText
                }
            }
            Item {
                anchors { top: parent.top; right: parent.right; topMargin: root.sp ? root.sp.pad : 0; rightMargin: root.sp ? root.sp.pad : 0 }
                width: root.tk ? root.tk.space.clock.mark.expanded : 0
                height: width
                Rectangle { anchors { top: parent.top; left: parent.left; right: parent.right } height: root.tk ? root.tk.space.clock.markWidth : 0; color: root.c ? root.c.clockAccent : "transparent" }
                Rectangle { anchors { top: parent.top; bottom: parent.bottom; right: parent.right } width: root.tk ? root.tk.space.clock.markWidth : 0; color: root.c ? root.c.clockAccent : "transparent" }
            }
        }

        // ---- login plate
        Plate {
            width: parent.width
            color: root.c ? root.c.panel : "transparent"
            border.color: !root.c ? "transparent" : root.failed ? root.c.critical : root.wrong ? root.c.warning : root.c.plateBorder
            clip: true
            Item {
                width: parent.width
                height: passCol.implicitHeight + (root.sp ? root.sp.pad + root.sp.pad : 0)
                RoundTile {
                    visible: root.wrong || root.failed
                    anchors { left: parent.left; top: parent.top; bottom: parent.bottom }
                    pattern: root.wrong ? "warning" : "error"
                    radius: "plate"
                }
                Column {
                    id: passCol
                    x: root.sp ? root.sp.pad : 0
                    y: x
                    width: parent.width - x - x
                    spacing: root.dlg ? root.dlg.gap : 0

                    // ---- session selector + theme toggle + preview badge
                    Row {
                        width: passCol.width
                        spacing: root.tk ? root.tk.space.panel.buttonSpacing : 0
                        Rectangle {
                            height: root.tk ? root.tk.space.panel.buttonHeight : 0
                            width: sessTxt.implicitWidth + (root.tk ? root.tk.space.panel.buttonPadX + root.tk.space.panel.buttonPadX : 0)
                            radius: root.tk ? root.tk.radius.small : 0
                            color: root.c ? (sessArea.containsMouse ? root.c.plateHover : root.c.plateRecess) : "transparent"
                            border.width: root.tk ? root.tk.border.row : 0
                            border.color: root.c ? root.c.panelItemBorder : "transparent"
                            BText {
                                id: sessTxt
                                anchors.centerIn: parent
                                role: "mono"; size: "code"; weight: "bold"
                                color: root.c ? root.c.panelInk : "transparent"
                                text: root.currentSession ? `SESSION · ${root.currentSession.name.toUpperCase()}` : "NO SESSION"
                            }
                            MouseArea {
                                id: sessArea
                                anchors.fill: parent
                                hoverEnabled: true
                                enabled: root.greeter.canSubmit
                                onClicked: root.greeter.cycleSession()
                            }
                        }
                        Rectangle {
                            height: root.tk ? root.tk.space.panel.buttonHeight : 0
                            width: schemeTxt.implicitWidth + (root.tk ? root.tk.space.panel.buttonPadX + root.tk.space.panel.buttonPadX : 0)
                            radius: root.tk ? root.tk.radius.small : 0
                            color: root.c ? (schemeArea.containsMouse ? root.c.plateHover : root.c.plateRecess) : "transparent"
                            border.width: root.tk ? root.tk.border.row : 0
                            border.color: root.c ? root.c.panelItemBorder : "transparent"
                            BText {
                                id: schemeTxt
                                anchors.centerIn: parent
                                role: "mono"; size: "code"; weight: "bold"
                                color: root.c ? root.c.panelSub : "transparent"
                                text: root.greeter.scheme.toUpperCase()
                            }
                            MouseArea {
                                id: schemeArea
                                anchors.fill: parent
                                hoverEnabled: true
                                onClicked: root.greeter.toggleScheme()
                            }
                        }
                        Rectangle {
                            visible: !root.greeter.available
                            height: root.tk ? root.tk.space.panel.buttonHeight : 0
                            width: prevTxt.implicitWidth + (root.tk ? root.tk.space.panel.buttonPadX + root.tk.space.panel.buttonPadX : 0)
                            radius: root.tk ? root.tk.radius.small : 0
                            color: root.c ? root.c.notice : "transparent"
                            BText {
                                id: prevTxt
                                anchors.centerIn: parent
                                role: "mono"; size: "code"; weight: "bold"
                                color: root.c ? root.c.noticeInk : "transparent"
                                text: "PREVIEW"
                            }
                        }
                    }

                    // ---- username row
                    Row {
                        width: passCol.width
                        spacing: root.tk ? root.tk.space.panel.buttonSpacing : 0
                        readonly property real nextWidth: nextUserBtn.visible ? nextUserBtn.width + spacing : 0
                        Rectangle {
                            width: passCol.width - parent.nextWidth
                            height: root.dlg ? root.dlg.fieldHeight : 0
                            radius: root.tk ? root.tk.radius.small : 0
                            color: root.c ? root.c.plateRecess : "transparent"
                            opacity: root.greeter.canSubmit ? 1 : (root.tk ? root.tk.space.panel.disabledOpacity : 1)
                            border.width: !root.tk ? 0 : userInput.activeFocus ? root.tk.space.panel.focusRing : root.tk.border.row
                            border.color: !root.c ? "transparent" : userInput.activeFocus ? root.c.focus : root.c.panelItemBorder

                            TextInput {
                                id: userInput
                                anchors { fill: parent; leftMargin: root.dlg ? root.dlg.fieldPadX : 0; rightMargin: root.dlg ? root.dlg.fieldPadX : 0 }
                                verticalAlignment: TextInput.AlignVCenter
                                clip: true
                                readOnly: !root.greeter.canSubmit
                                color: root.c ? root.c.panelInk : "transparent"
                                selectionColor: root.c ? root.c.notice : "transparent"
                                font.family: Tokens.family("ui")
                                font.pixelSize: root.tk ? root.tk.type.size.panelBody : 0
                                Component.onCompleted: text = root.greeter.username
                                Connections {
                                    target: root.greeter
                                    function onUsernameChanged() { if (userInput.text !== root.greeter.username) userInput.text = root.greeter.username; }
                                }
                                onTextEdited: root.greeter.setUsername(text)
                                Keys.onPressed: (e) => {
                                    if (e.key === Qt.Key_Return || e.key === Qt.Key_Enter || e.key === Qt.Key_Tab || e.key === Qt.Key_Backtab) {
                                        root.greeter.focusSecret();
                                        e.accepted = true;
                                    }
                                }
                            }
                            BText {
                                visible: userInput.length === 0
                                anchors { left: parent.left; leftMargin: root.dlg ? root.dlg.fieldPadX : 0; verticalCenter: parent.verticalCenter }
                                role: "mono"; size: "code"
                                color: root.c ? root.c.panelSub : "transparent"
                                text: "USERNAME"
                            }
                        }
                        Rectangle {
                            id: nextUserBtn
                            visible: root.greeter.users && root.greeter.users.length > 1
                            height: root.dlg ? root.dlg.fieldHeight : 0
                            width: nextTxt.implicitWidth + (root.tk ? root.tk.space.panel.buttonPadX + root.tk.space.panel.buttonPadX : 0)
                            radius: root.tk ? root.tk.radius.small : 0
                            color: root.c ? (nextArea.containsMouse ? root.c.plateHover : root.c.plateRecess) : "transparent"
                            border.width: root.tk ? root.tk.border.row : 0
                            border.color: root.c ? root.c.panelItemBorder : "transparent"
                            BText {
                                id: nextTxt
                                anchors.centerIn: parent
                                role: "mono"; size: "code"; weight: "bold"
                                color: root.c ? root.c.panelInk : "transparent"
                                text: "USER ›"
                            }
                            MouseArea {
                                id: nextArea
                                anchors.fill: parent
                                hoverEnabled: true
                                enabled: root.greeter.canSubmit
                                onClicked: root.greeter.cycleUser()
                            }
                        }
                    }

                    // ---- password slot (host SecretField renders inside fieldSlot)
                    Rectangle {
                        width: passCol.width
                        height: root.dlg ? root.dlg.fieldHeight : 0
                        radius: root.tk ? root.tk.radius.small : 0
                        color: root.c ? root.c.plateRecess : "transparent"
                        opacity: root.greeter.canSubmit ? 1 : (root.tk ? root.tk.space.panel.disabledOpacity : 1)
                        border.width: !root.tk ? 0 : root.ui.fieldFocused ? root.tk.space.panel.focusRing : root.tk.border.row
                        border.color: !root.c ? "transparent" : root.wrong ? root.c.warning : root.failed ? root.c.critical : root.ui.fieldFocused ? root.c.focus : root.c.panelItemBorder
                        Item { id: fieldSlot; anchors.fill: parent }
                        BText {
                            visible: root.ui.empty
                            anchors { left: parent.left; leftMargin: root.dlg ? root.dlg.fieldPadX : 0; verticalCenter: parent.verticalCenter }
                            role: "mono"; size: "code"
                            color: root.c ? root.c.panelSub : "transparent"
                            text: root.phase === "authenticating" ? "CHECKING…"
                                : root.phase === "launching" ? "LAUNCHING…"
                                : (root.greeter.prompt || "PASSWORD").toUpperCase()
                        }
                        Rectangle {
                            visible: root.greeter.capsOn
                            anchors { right: parent.right; rightMargin: root.sp ? root.sp.capsPadX : 0; verticalCenter: parent.verticalCenter }
                            width: caps.implicitWidth + (root.sp ? root.sp.capsPadX + root.sp.capsPadX : 0)
                            height: caps.implicitHeight + (root.tk ? root.tk.space.row.tagPadY + root.tk.space.row.tagPadY : 0)
                            radius: root.tk ? root.tk.radius.small : 0
                            color: root.c ? root.c.warning : "transparent"
                            BText { id: caps; anchors.centerIn: parent; role: "mono"; size: "rowTag"; color: root.c ? root.c.warningInk : "transparent"; text: "CAPS" }
                        }
                    }

                    // ---- state banner
                    Rectangle {
                        visible: stateText.text !== ""
                        width: passCol.width
                        height: stateText.implicitHeight + (root.sp ? root.sp.capsPadX : 0)
                        radius: root.tk ? root.tk.radius.small : 0
                        color: !root.c ? "transparent" : root.wrong ? root.c.warning : root.c.transparent
                        BText {
                            id: stateText
                            anchors {
                                left: parent.left; right: parent.right; verticalCenter: parent.verticalCenter
                                leftMargin: root.wrong && root.sp ? root.sp.capsPadX : 0
                                rightMargin: root.wrong && root.sp ? root.sp.capsPadX : 0
                            }
                            wrapMode: Text.Wrap
                            textFormat: Text.PlainText
                            role: "mono"; size: "code"; weight: "bold"
                            color: !root.c ? "transparent" : root.wrong ? root.c.warningInk : root.failed ? root.c.critical : root.c.panelSub
                            text: root.phase === "authenticating" ? "CHECKING…"
                                : root.phase === "launching" ? "LAUNCHING…"
                                : root.wrong ? "AUTHENTICATION FAILED."
                                : root.failed ? "GREETD ERROR." : ""
                        }
                    }

                    // ---- PAM / greetd message
                    BText {
                        visible: text !== ""
                        width: passCol.width
                        wrapMode: Text.Wrap
                        textFormat: Text.PlainText
                        role: "ui"; size: "panelSub"; weight: "regular"
                        color: !root.c ? "transparent" : root.greeter.messageIsError ? root.c.critical : root.c.panelSub
                        text: root.greeter.message
                    }

                    // ---- footer hints + power / preview quit buttons
                    Item {
                        width: passCol.width
                        height: Math.max(hintTxt.implicitHeight, actRow.implicitHeight)
                        BText {
                            id: hintTxt
                            anchors { left: parent.left; verticalCenter: parent.verticalCenter }
                            role: "mono"; size: "code"
                            color: root.c ? root.c.panelSub : "transparent"
                            text: "ENTER · TAB USER · ESC"
                        }
                        Row {
                            id: actRow
                            anchors { right: parent.right; verticalCenter: parent.verticalCenter }
                            spacing: root.tk ? root.tk.space.panel.buttonSpacing : 0
                            Rectangle {
                                height: root.tk ? root.tk.space.panel.buttonHeight : 0
                                width: rebTxt.implicitWidth + (root.tk ? root.tk.space.panel.buttonPadX + root.tk.space.panel.buttonPadX : 0)
                                radius: root.tk ? root.tk.radius.small : 0
                                color: root.c ? (root.greeter.powerConfirm === "reboot" ? root.c.warning : rebArea.containsMouse ? root.c.plateHover : root.c.plateRecess) : "transparent"
                                border.width: root.tk ? root.tk.border.row : 0
                                border.color: root.c ? root.c.panelItemBorder : "transparent"
                                BText {
                                    id: rebTxt
                                    anchors.centerIn: parent
                                    role: "mono"; size: "code"; weight: "bold"
                                    color: root.c ? (root.greeter.powerConfirm === "reboot" ? root.c.warningInk : root.c.panelSub) : "transparent"
                                    text: root.greeter.powerConfirm === "reboot" ? "CONFIRM?" : "REBOOT"
                                }
                                MouseArea { id: rebArea; anchors.fill: parent; hoverEnabled: true; enabled: root.greeter.canSubmit; onClicked: root.greeter.powerAction("reboot") }
                            }
                            Rectangle {
                                height: root.tk ? root.tk.space.panel.buttonHeight : 0
                                width: pwrTxt.implicitWidth + (root.tk ? root.tk.space.panel.buttonPadX + root.tk.space.panel.buttonPadX : 0)
                                radius: root.tk ? root.tk.radius.small : 0
                                color: root.c ? (root.greeter.powerConfirm === "poweroff" ? root.c.critical : pwrArea.containsMouse ? root.c.plateHover : root.c.plateRecess) : "transparent"
                                border.width: root.tk ? root.tk.border.row : 0
                                border.color: root.c ? root.c.panelItemBorder : "transparent"
                                BText {
                                    id: pwrTxt
                                    anchors.centerIn: parent
                                    role: "mono"; size: "code"; weight: "bold"
                                    color: root.c ? (root.greeter.powerConfirm === "poweroff" ? root.c.criticalInk : root.c.panelSub) : "transparent"
                                    text: root.greeter.powerConfirm === "poweroff" ? "CONFIRM?" : "POWEROFF"
                                }
                                MouseArea { id: pwrArea; anchors.fill: parent; hoverEnabled: true; enabled: root.greeter.canSubmit; onClicked: root.greeter.powerAction("poweroff") }
                            }
                            Rectangle {
                                visible: !root.greeter.available
                                height: root.tk ? root.tk.space.panel.buttonHeight : 0
                                width: quitTxt.implicitWidth + (root.tk ? root.tk.space.panel.buttonPadX + root.tk.space.panel.buttonPadX : 0)
                                radius: root.tk ? root.tk.radius.small : 0
                                color: root.c ? (quitArea.containsMouse ? root.c.plateHover : root.c.plateRecess) : "transparent"
                                border.width: root.tk ? root.tk.border.row : 0
                                border.color: root.c ? root.c.panelItemBorder : "transparent"
                                BText { id: quitTxt; anchors.centerIn: parent; role: "mono"; size: "code"; weight: "bold"; color: root.c ? root.c.panelInk : "transparent"; text: "QUIT" }
                                MouseArea { id: quitArea; anchors.fill: parent; hoverEnabled: true; onClicked: root.greeter.quitPreview() }
                            }
                        }
                    }
                }
            }
        }
    }
}
