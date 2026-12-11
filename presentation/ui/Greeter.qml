pragma ComponentBehavior: Bound

import QtQuick

// Editorial split greetd login screen (designed to match hyprlock 1:1):
// vertically centered clock plate (left) + minimal auth plate (right),
// with standard neutral session, theme, and power pills tucked in the bottom-left.
Item {
    id: root
    required property var greeter
    required property var ui

    readonly property var tk: Tokens.ok ? Tokens.t : null
    readonly property var sp: tk ? tk.space.lock : null
    readonly property var dlg: tk ? tk.space.dialog : null
    readonly property var pnl: tk ? tk.space.panel : null
    readonly property var c: tk ? tk.color : null
    readonly property string phase: greeter.phase
    readonly property bool wrong: phase === "wrong"
    readonly property bool failed: phase === "error"
    readonly property bool busy: phase === "authenticating" || phase === "launching"
    readonly property real edgePad: sp ? sp.pad + sp.pad : 0
    readonly property Item secretSlot: passField.secretSlot
    readonly property var secretStyle: ({
        color: c ? c.ink : "transparent",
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
                blackout.opacity = 1;
                Qt.callLater(() => root.greeter.transitionDone());
            }
        } else {
            exitAnim.stop();
            mainLayer.opacity = 1;
            blackout.opacity = 0;
            clockSlide.x = 0;
            plateSlide.x = 0;
            pillsSlide.y = 0;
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

    SequentialAnimation {
        id: exitAnim
        running: false
        ParallelAnimation {
            NumberAnimation {
                target: clockSlide; property: "x"
                from: 0; to: -(clockPlate.width + root.edgePad + root.edgePad + root.edgePad)
                duration: root.tk ? root.tk.motion.collapseMs : 0
                easing.type: root.tk ? Easing.BezierSpline : Easing.Linear   // token-lint: allow (curve from tokens.json)
                easing.bezierCurve: root.tk ? root.tk.motion.collapseCurve.concat([1, 1]) : []
            }
            NumberAnimation {
                target: plateSlide; property: "x"
                from: 0; to: loginPlate.width + root.edgePad + root.edgePad + root.edgePad
                duration: root.tk ? root.tk.motion.collapseMs : 0
                easing.type: root.tk ? Easing.BezierSpline : Easing.Linear   // token-lint: allow (curve from tokens.json)
                easing.bezierCurve: root.tk ? root.tk.motion.collapseCurve.concat([1, 1]) : []
            }
            NumberAnimation {
                target: pillsSlide; property: "y"
                from: 0; to: pillsRow.height + root.edgePad + root.edgePad
                duration: root.tk ? root.tk.motion.collapseMs : 0
                easing.type: root.tk ? Easing.BezierSpline : Easing.Linear   // token-lint: allow (curve from tokens.json)
                easing.bezierCurve: root.tk ? root.tk.motion.collapseCurve.concat([1, 1]) : []
            }
            NumberAnimation {
                target: mainLayer; property: "opacity"
                from: 1; to: 0
                duration: root.tk ? root.tk.motion.collapseMs : 0
                easing.type: root.tk ? Easing.BezierSpline : Easing.Linear   // token-lint: allow (curve from tokens.json)
                easing.bezierCurve: root.tk ? root.tk.motion.collapseCurve.concat([1, 1]) : []
            }
        }
        NumberAnimation {
            target: blackout; property: "opacity"
            from: 0; to: 1
            duration: root.tk ? root.tk.motion.fadeMs : 0
            easing.type: root.tk ? Easing.BezierSpline : Easing.Linear   // token-lint: allow (curve from tokens.json)
            easing.bezierCurve: root.tk ? root.tk.motion.collapseCurve.concat([1, 1]) : []
        }
        onFinished: root.greeter.transitionDone()
    }

    Item {
        id: mainLayer
        anchors.fill: parent

        // Vertically centered horizontal split: clock plate on the left, auth plate on the right.
        Item {
            anchors {
                left: parent.left
                right: parent.right
                verticalCenter: parent.verticalCenter
                leftMargin: root.edgePad + root.edgePad
                rightMargin: root.edgePad + root.edgePad
            }
            height: Math.max(clockPlate.height, loginPlate.implicitHeight)

            // On a plate, so the time reads over any wallpaper.
            Plate {
                id: clockPlate
                readonly property real pad: root.sp ? root.sp.pad : 0
                transform: Translate { id: clockSlide; x: 0 }
                anchors {
                    left: parent.left
                    verticalCenter: parent.verticalCenter
                }
                width: implicitWidth + pad + pad
                height: implicitHeight + pad + pad
                fill: "surface"
                hasOverrideBorder: true
                overrideBorderColor: root.c ? root.c.line : "transparent"

                Column {
                    id: clockCol
                    x: clockPlate.pad
                    y: clockPlate.pad
                    spacing: root.dlg ? root.dlg.gap : 0

                    BText {
                        role: "ui"; size: "lockTime"; weight: "bold"
                        lineHeightToken: "clockTime"
                        spacing: "clockTime"
                        color: root.c ? root.c.ink : "transparent"
                        text: `${root.two(root.greeter.hours)}:${root.two(root.greeter.minutes)}`
                    }
                    Rectangle {
                        width: root.sp ? root.sp.pad + root.sp.pad : 0
                        height: root.tk ? root.tk.border.bar : 0
                        color: root.c ? root.c.accent : "transparent"
                    }
                    BText {
                        role: "mono"; size: "lockDate"; weight: "bold"; spacing: "clockDate"
                        color: root.c ? root.c.ink : "transparent"
                        text: root.greeter.dateText
                    }
                }
            }

            Plate {
                id: loginPlate
                transform: Translate { id: plateSlide; x: 0 }
                anchors {
                    right: parent.right
                    verticalCenter: parent.verticalCenter
                }
                width: root.dlg ? root.dlg.width : 0
                fill: "surface"
                hasOverrideBorder: true
                overrideBorderColor: !root.c ? "transparent" : root.failed ? root.c.critical : root.wrong ? root.c.accent : root.c.line
                clip: true

                Item {
                    width: parent.width
                    height: passCol.implicitHeight + (root.dlg ? root.dlg.pad + root.dlg.pad : 0)

                    SurfaceFill {
                        visible: root.wrong || root.failed
                        anchors { left: parent.left; top: parent.top; bottom: parent.bottom }
                        width: root.tk ? root.tk.edge.expanded : 0
                        topLeftRadius: loginPlate.radius
                        bottomLeftRadius: loginPlate.radius
                        fillColor: !root.c ? "transparent" : root.wrong ? root.c.accent : root.c.critical
                        pattern: !root.tk ? "none" : root.wrong ? root.tk.decor.indicator.warning : root.tk.decor.indicator.error
                        patternColor: !root.c ? "transparent" : root.wrong ? root.c.accentInk : root.c.criticalInk
                    }

                    Column {
                        id: passCol
                        x: root.dlg ? root.dlg.pad : 0
                        y: x
                        width: parent.width - x - x
                        spacing: root.dlg ? root.dlg.gap : 0

                        Row {
                            width: passCol.width
                            spacing: root.pnl ? root.pnl.buttonSpacing : 0
                            readonly property real nextWidth: nextUserBtn.visible ? nextUserBtn.width + spacing : 0
                            Rectangle {
                                width: passCol.width - parent.nextWidth
                                height: root.dlg ? root.dlg.fieldHeight : 0
                                radius: root.tk ? root.tk.radius.small : 0
                                color: root.c ? root.c.recess : "transparent"
                                opacity: root.greeter.canSubmit ? 1 : (root.pnl ? root.pnl.disabledOpacity : 1)
                                border.width: !root.tk ? 0 : userInput.activeFocus ? root.pnl.focusRing : root.tk.border.row
                                border.color: !root.c ? "transparent" : userInput.activeFocus ? root.c.accent : root.c.line

                                TextInput {
                                    id: userInput
                                    anchors { fill: parent; leftMargin: root.dlg ? root.dlg.fieldPadX : 0; rightMargin: root.dlg ? root.dlg.fieldPadX : 0 }
                                    verticalAlignment: TextInput.AlignVCenter
                                    clip: true
                                    readOnly: !root.greeter.canSubmit
                                    color: root.c ? root.c.ink : "transparent"
                                    selectionColor: root.c ? root.c.accent : "transparent"
                                    selectedTextColor: root.c ? root.c.accentInk : "transparent"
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
                                    color: root.c ? root.c.inkMuted : "transparent"
                                    text: "USERNAME"
                                }
                            }
                            Rectangle {
                                id: nextUserBtn
                                visible: root.greeter.users && root.greeter.users.length > 1
                                height: root.dlg ? root.dlg.fieldHeight : 0
                                width: nextTxt.implicitWidth + (root.pnl ? root.pnl.buttonPadX + root.pnl.buttonPadX : 0)
                                radius: root.tk ? root.tk.radius.small : 0
                                color: root.c ? (nextArea.containsMouse ? Tokens.alpha(root.c.ink, "hover") : root.c.recess) : "transparent"
                                border.width: root.tk ? root.tk.border.row : 0
                                border.color: root.c ? root.c.line : "transparent"
                                BText {
                                    id: nextTxt
                                    anchors.centerIn: parent
                                    role: "mono"; size: "code"; weight: "bold"
                                    color: root.c ? root.c.ink : "transparent"
                                    text: "USER ›"
                                }
                                MouseArea {
                                    id: nextArea
                                    anchors.fill: parent
                                    hoverEnabled: true
                                    cursorShape: Qt.PointingHandCursor
                                    enabled: root.greeter.canSubmit
                                    onClicked: root.greeter.cycleUser()
                                }
                            }
                        }

                        SecretFieldBox {
                            id: passField
                            width: passCol.width
                            canSubmit: root.greeter.canSubmit
                            fieldFocused: root.ui.fieldFocused
                            empty: root.ui.empty
                            warningState: root.wrong
                            errorState: root.failed
                            capsOn: root.greeter.capsOn
                            placeholder: root.phase === "authenticating" ? "CHECKING…"
                                : root.phase === "launching" ? "LAUNCHING…"
                                : (root.greeter.prompt || "PASSWORD").toUpperCase()
                        }

                        Rectangle {
                            visible: stateText.text !== ""
                            width: passCol.width
                            height: stateText.implicitHeight + (root.sp ? root.sp.capsPadX : 0)
                            radius: root.tk ? root.tk.radius.small : 0
                            color: !root.c ? "transparent" : root.wrong ? root.c.accent : root.c.transparent
                            BText {
                                id: stateText
                                anchors { left: parent.left; right: parent.right; verticalCenter: parent.verticalCenter; leftMargin: root.sp ? root.sp.capsPadX : 0; rightMargin: root.sp ? root.sp.capsPadX : 0 }
                                wrapMode: Text.Wrap
                                role: "mono"; size: "panelSub"; weight: root.wrong ? "bold" : "regular"
                                color: !root.c ? "transparent" : root.wrong ? root.c.accentInk : root.failed ? root.c.critical : root.c.inkMuted
                                text: root.greeter.message || ""
                            }
                        }
                    }
                }
            }
        }

        // Bottom-left corner: standard neutral pills for session, theme, preview, and power actions.
        Row {
            id: pillsRow
            transform: Translate { id: pillsSlide; y: 0 }
            anchors {
                left: parent.left
                bottom: parent.bottom
                leftMargin: root.edgePad + root.edgePad
                bottomMargin: root.edgePad
            }
            spacing: root.pnl ? root.pnl.buttonSpacing : 0

            Rectangle {
                height: root.pnl ? root.pnl.buttonHeight : 0
                width: sessTxt.implicitWidth + (root.pnl ? root.pnl.buttonPadX + root.pnl.buttonPadX : 0)
                radius: root.tk ? root.tk.radius.small : 0
                color: root.c ? (sessArea.containsMouse ? Tokens.alpha(root.c.ink, "hover") : root.c.surface) : "transparent"
                border.width: root.tk ? root.tk.border.row : 0
                border.color: root.c ? root.c.line : "transparent"
                BText {
                    id: sessTxt
                    anchors.centerIn: parent
                    role: "mono"; size: "code"; weight: "bold"
                    color: root.c ? root.c.ink : "transparent"
                    text: root.currentSession ? `SESSION · ${root.currentSession.name.toUpperCase()} [F2]` : "NO SESSION"
                }
                MouseArea {
                    id: sessArea
                    anchors.fill: parent
                    hoverEnabled: true
                    cursorShape: Qt.PointingHandCursor
                    enabled: root.greeter.canSubmit
                    onClicked: root.greeter.cycleSession()
                }
            }

            Rectangle {
                height: root.pnl ? root.pnl.buttonHeight : 0
                width: schemeTxt.implicitWidth + (root.pnl ? root.pnl.buttonPadX + root.pnl.buttonPadX : 0)
                radius: root.tk ? root.tk.radius.small : 0
                color: root.c ? (schemeArea.containsMouse ? Tokens.alpha(root.c.ink, "hover") : root.c.surface) : "transparent"
                border.width: root.tk ? root.tk.border.row : 0
                border.color: root.c ? root.c.line : "transparent"
                BText {
                    id: schemeTxt
                    anchors.centerIn: parent
                    role: "mono"; size: "code"; weight: "bold"
                    color: root.c ? root.c.inkMuted : "transparent"
                    text: `${root.greeter.scheme.toUpperCase()} [F3]`
                }
                MouseArea {
                    id: schemeArea
                    anchors.fill: parent
                    hoverEnabled: true
                    cursorShape: Qt.PointingHandCursor
                    onClicked: root.greeter.toggleScheme()
                }
            }

            Repeater {
                model: root.greeter.powerConfirm === ""
                    ? [
                        { id: "suspend", label: "SUSPEND", crit: false },
                        { id: "reboot", label: "REBOOT", crit: false },
                        { id: "poweroff", label: "POWER", crit: true },
                    ]
                    : [
                        { id: "cancel", label: "CANCEL", crit: false },
                        { id: root.greeter.powerConfirm, label: `CONFIRM ${root.greeter.powerConfirm.toUpperCase()}`, crit: true },
                    ]
                Rectangle {
                    id: pwrBtn
                    required property var modelData
                    height: root.pnl ? root.pnl.buttonHeight : 0
                    width: pwrTxt.implicitWidth + (root.pnl ? root.pnl.buttonPadX + root.pnl.buttonPadX : 0)
                    radius: root.tk ? root.tk.radius.small : 0
                    color: !root.c ? "transparent"
                        : pwrBtn.modelData.crit && root.greeter.powerConfirm !== "" ? root.c.critical
                        : pwrArea.containsMouse ? Tokens.alpha(root.c.ink, "hover") : root.c.surface
                    border.width: root.tk ? root.tk.border.row : 0
                    border.color: !root.c ? "transparent"
                        : pwrBtn.modelData.crit && root.greeter.powerConfirm !== "" ? root.c.critical : root.c.line
                    BText {
                        id: pwrTxt
                        anchors.centerIn: parent
                        role: "mono"; size: "code"; weight: "bold"
                        color: !root.c ? "transparent"
                            : pwrBtn.modelData.crit && root.greeter.powerConfirm !== "" ? root.c.criticalInk
                            : pwrBtn.modelData.crit ? root.c.critical : root.c.inkMuted
                        text: pwrBtn.modelData.label
                    }
                    MouseArea {
                        id: pwrArea
                        anchors.fill: parent
                        hoverEnabled: true
                        cursorShape: Qt.PointingHandCursor
                        onClicked: root.greeter.powerAction(pwrBtn.modelData.id)
                    }
                }
            }

            Rectangle {
                visible: !root.greeter.available
                height: root.pnl ? root.pnl.buttonHeight : 0
                width: quitTxt.implicitWidth + (root.pnl ? root.pnl.buttonPadX + root.pnl.buttonPadX : 0)
                radius: root.tk ? root.tk.radius.small : 0
                color: root.c ? (quitArea.containsMouse ? Tokens.alpha(root.c.ink, "hover") : root.c.surface) : "transparent"
                border.width: root.tk ? root.tk.border.row : 0
                border.color: root.c ? root.c.line : "transparent"
                BText {
                    id: quitTxt
                    anchors.centerIn: parent
                    role: "mono"; size: "code"; weight: "bold"
                    color: root.c ? root.c.inkMuted : "transparent"
                    text: "PREVIEW · QUIT"
                }
                MouseArea {
                    id: quitArea
                    anchors.fill: parent
                    hoverEnabled: true
                    cursorShape: Qt.PointingHandCursor
                    onClicked: root.greeter.quitPreview()
                }
            }
        }
    }

    Rectangle {
        id: blackout
        anchors.fill: parent
        color: "#000000"   // token-lint: allow (pure black DRM handoff curtain)
        opacity: 0
        visible: opacity > 0
    }
}
