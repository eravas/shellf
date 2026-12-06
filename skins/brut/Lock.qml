pragma ComponentBehavior: Bound

import QtQuick

// brut's lock screen (Stage 10e milestone 5; changes.md "not specified": designed in CARGO's
// language). Behaviour is the host's (LockScreen.qml): Enter submits, Esc clears the field
// without touching PAM, the field is the host's, drawn over `secretSlot`; this view never
// holds an unlock (hold stays unused) and never sees the text.
// The ground: concrete (warm black in dark) with the decal rail's language at its edges. On
// every screen the clock monolith: Germania One time, the date in orange mono. On the primary
// screen the pass plate below it: the field, Caps Lock, and every PAM state stated:
// CHECKING, WRONG (+ attempts left), LOCKED OUT (hazard edge), ERR, PAM's own message.
// Static: nothing animates.
Rectangle {
    id: root
    required property var contract   // lock (facade)
    required property var clock
    required property var skin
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

    color: c ? c.lockGround : "transparent"

    // ---- the decals at the edges: + marks in the corners, a tick ladder, the stencil code
    Repeater {
        model: 4   // token-lint: allow (four corners)
        BText {
            required property int index
            x: index % 2 === 0 ? (root.sp ? root.sp.markInset : 0) : root.width - width - (root.sp ? root.sp.markInset : 0)   // token-lint: allow (corner index)
            y: index < 2 ? (root.sp ? root.sp.markInset : 0) : root.height - height - (root.sp ? root.sp.markInset : 0)   // token-lint: allow (corner index)
            role: "mono"; size: "rail"
            color: root.c ? root.c.lockMark : "transparent"
            text: root.tk ? root.tk.codes.railMark : ""
        }
    }
    Tile {
        x: root.sp ? root.sp.markInset : 0
        anchors.verticalCenter: parent.verticalCenter
        width: root.sp ? root.sp.tickWidth : 0
        height: root.sp ? root.sp.tickLength : 0
        pattern: "railTicks"
    }
    Item {
        anchors { right: parent.right; rightMargin: root.sp ? root.sp.markInset : 0; verticalCenter: parent.verticalCenter }
        width: stencil.implicitHeight
        height: stencil.implicitWidth
        BText {
            id: stencil
            anchors.centerIn: parent
            rotation: root.tk ? root.tk.space.rail.rotation : 0
            role: "mono"; size: "rail"; spacing: "rail"
            color: root.c ? root.c.railText : "transparent"
            text: root.tk ? root.tk.codes.lockRail : ""
        }
    }

    Column {
        anchors.centerIn: parent
        width: root.sp ? root.sp.plateWidth : 0
        spacing: root.sp ? root.sp.gap : 0

        // ---- the clock monolith
        ClockMonolith {
            width: parent.width
            code: root.tk ? root.tk.codes.lock : null
            timeText: root.clock.detail.hours !== undefined ? `${root.two(root.clock.detail.hours)}:${root.two(root.clock.detail.minutes)}` : root.clock.label
            dateText: isNaN(root.day.getTime()) ? (root.clock.detail.dateText ?? "") : root.day.toLocaleDateString(Qt.locale(), Locale.LongFormat).toUpperCase()
        }

        // ---- the pass plate (primary screen only)
        Plate {
            visible: root.primary
            width: parent.width
            color: root.c ? root.c.panel : "transparent"
            border.color: !root.c ? "transparent" : root.out || root.failed ? root.c.critical : root.wrong ? root.c.warning : color
            clip: true
            Item {
                width: parent.width
                height: pass.implicitHeight + (root.sp ? root.sp.pad + root.sp.pad : 0)
                RoundTile {   // a wrong password: hazard; locked out or an error: the critical stripe
                    visible: root.wrong || root.out || root.failed
                    anchors { left: parent.left; top: parent.top; bottom: parent.bottom }
                    pattern: root.wrong ? "warning" : root.failed ? "error" : "critical"
                    radius: "plate"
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
                    Rectangle {   // the state, stated (warning uses a high-contrast pill)
                        visible: stateText.text !== ""
                        width: pass.width
                        height: stateText.implicitHeight + (root.sp ? root.sp.capsPadX : 0)
                        radius: root.tk ? root.tk.radius.small : 0
                        color: !root.c ? "transparent" : root.wrong ? root.c.warning : root.c.transparent
                        BText {
                            id: stateText
                            anchors { left: parent.left; right: parent.right; verticalCenter: parent.verticalCenter
                                leftMargin: root.wrong && root.sp ? root.sp.capsPadX : 0; rightMargin: root.wrong && root.sp ? root.sp.capsPadX : 0 }
                            wrapMode: Text.Wrap
                            role: "mono"; size: "code"; weight: "bold"
                            color: !root.c ? "transparent" : root.wrong ? root.c.warningInk : root.out || root.failed ? root.c.critical : root.c.panelSub
                            text: root.st === "checking" ? "CHECKING…"
                                : root.wrong ? `WRONG PASSWORD.${root.d.hint ? " " + root.d.hint.toUpperCase() : ""}`
                                : root.out ? `LOCKED OUT. ${(root.d.lockoutText ?? "").toUpperCase()}`
                                : root.failed ? `ERR · ${(root.d.error ?? "").toUpperCase()}` : ""
                        }
                    }
                    BText {   // PAM's own text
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
