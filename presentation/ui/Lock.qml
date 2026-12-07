pragma ComponentBehavior: Bound

import QtQuick

// Session lock view: draws ClockMonolith + pass plate (primary screen only).
// Behaviour stays in LockScreen.qml; this view never touches WlSessionLock or unlocks.
SurfaceFill {
    id: root
    required property var contract   // lock (facade)
    required property var clock
    required property bool primary
    property var hold: null
    required property var ui          // empty, fieldFocused
    readonly property var tk: Tokens.ok ? Tokens.t : null
    readonly property var sp: tk ? tk.space.lock : null
    readonly property var c: tk ? tk.color : null
    readonly property var d: contract.detail ?? ({})
    readonly property string st: contract.state
    readonly property bool wrong: st === "wrong"
    readonly property bool out: st === "lockedOut"
    readonly property bool failed: st === "error"
    readonly property Item secretSlot: passField.secretSlot
    readonly property var secretStyle: ({
        color: c ? c.panelInk : "transparent",
        font: Qt.font({ family: Tokens.family("ui"), pixelSize: tk ? tk.type.size.panelBody : 0 }),
        padX: tk ? tk.space.dialog.fieldPadX : 0,
    })
    function two(n) { return n === undefined || n === null ? "--" : String(n).padStart(2, "0"); }   // token-lint: allow (two digits)
    readonly property date day: (clock.detail.isoDate ?? "") !== "" ? new Date(`${clock.detail.isoDate}T12:00:00`) : new Date(NaN)

    fillColor: c ? c.lockGround : "transparent"
    pattern: tk ? tk.decor.lockBackdropPattern : "none"
    patternColor: c ? c.decorMark : "transparent"

    Column {
        anchors.centerIn: parent
        width: root.sp ? root.sp.plateWidth : 0
        spacing: root.sp ? root.sp.gap : 0

        ClockMonolith {
            width: parent.width
            timeText: root.clock.detail.hours !== undefined ? `${root.two(root.clock.detail.hours)}:${root.two(root.clock.detail.minutes)}` : root.clock.label
            dateText: isNaN(root.day.getTime()) ? (root.clock.detail.dateText ?? "") : root.day.toLocaleDateString(Qt.locale(), Locale.LongFormat).toUpperCase()
        }

        Plate {
            id: passPlate
            visible: root.primary
            width: parent.width
            fill: "panel"
            hasOverrideBorder: true
            overrideBorderColor: !root.c ? "transparent" : root.out || root.failed ? root.c.critical : root.wrong ? root.c.warning : fillColor
            clip: true
            Item {
                width: parent.width
                height: pass.implicitHeight + (root.sp ? root.sp.pad + root.sp.pad : 0)
                SurfaceFill {
                    visible: root.wrong || root.out || root.failed
                    anchors { left: parent.left; top: parent.top; bottom: parent.bottom }
                    width: root.tk ? root.tk.edge.expanded : 0
                    topLeftRadius: passPlate.radius
                    bottomLeftRadius: passPlate.radius
                    fillColor: !root.c ? "transparent" : root.wrong ? root.c.warning : root.c.critical
                    pattern: !root.tk ? "none" : root.wrong ? root.tk.decor.indicator.warning : root.failed ? root.tk.decor.indicator.error : root.tk.decor.indicator.critical
                    patternColor: !root.c ? "transparent" : root.wrong ? root.c.warningInk : root.c.criticalInk
                }
                Column {
                    id: pass
                    x: root.sp ? root.sp.pad : 0
                    y: x
                    width: parent.width - x - x
                    spacing: root.tk ? root.tk.space.dialog.gap : 0
                    SecretFieldBox {
                        id: passField
                        width: pass.width
                        canSubmit: root.d.canSubmit
                        fieldFocused: root.ui.fieldFocused
                        empty: root.ui.empty
                        warningState: root.wrong
                        errorState: root.out || root.failed
                        capsOn: root.d.caps === "on"
                        placeholder: root.st === "checking" ? "CHECKING…" : (root.d.prompt || "PASSWORD").toUpperCase()
                    }
                    Rectangle {
                        visible: stateText.text !== ""
                        width: pass.width
                        height: stateText.implicitHeight + (root.sp ? root.sp.capsPadX : 0)
                        radius: root.tk ? root.tk.radius.small : 0
                        color: !root.c ? "transparent" : root.wrong ? root.c.warning : root.c.transparent
                        BText {
                            id: stateText
                            anchors {
                                left: parent.left; right: parent.right; verticalCenter: parent.verticalCenter
                                leftMargin: root.wrong && root.sp ? root.sp.capsPadX : 0; rightMargin: root.wrong && root.sp ? root.sp.capsPadX : 0
                            }
                            wrapMode: Text.Wrap
                            role: "mono"; size: "code"; weight: "bold"
                            color: !root.c ? "transparent" : root.wrong ? root.c.warningInk : root.out || root.failed ? root.c.critical : root.c.panelSub
                            text: root.st === "checking" ? "CHECKING…"
                                : root.wrong ? `WRONG PASSWORD.${root.d.hint ? " " + root.d.hint.toUpperCase() : ""}`
                                : root.out ? `LOCKED OUT. ${(root.d.lockoutText ?? "").toUpperCase()}`
                                : root.failed ? `ERR · ${(root.d.error ?? "").toUpperCase()}` : ""
                        }
                    }
                    BText {
                        visible: text !== ""
                        width: pass.width
                        wrapMode: Text.Wrap
                        textFormat: Text.PlainText
                        role: "ui"; size: "panelSub"; weight: "regular"
                        color: !root.c ? "transparent" : root.d.messageIsError ? root.c.critical : root.c.panelSub
                        text: root.d.message ?? ""
                    }
                    BText {
                        role: "mono"; size: "code"
                        color: root.c ? root.c.panelSub : "transparent"
                        text: "ENTER · ESC CLEARS"
                    }
                }
            }
        }
    }
}
