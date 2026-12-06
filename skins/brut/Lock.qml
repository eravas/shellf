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
    readonly property Item secretSlot: fieldSlot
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
        Plate {
            id: clockPlate
            width: parent.width
            code: root.tk ? root.tk.codes.lock : null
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
                    text: root.clock.detail.hours !== undefined ? `${root.two(root.clock.detail.hours)}:${root.two(root.clock.detail.minutes)}` : root.clock.label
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
                    text: isNaN(root.day.getTime()) ? (root.clock.detail.dateText ?? "") : root.day.toLocaleDateString(Qt.locale(), Locale.LongFormat).toUpperCase()
                }
            }
            // the orange corner mark, as on the bar's clock
            Item {
                anchors { top: parent.top; right: parent.right; topMargin: root.sp ? root.sp.pad : 0; rightMargin: root.sp ? root.sp.pad : 0 }
                width: root.tk ? root.tk.space.clock.mark.expanded : 0
                height: width
                Rectangle { anchors { top: parent.top; left: parent.left; right: parent.right } height: root.tk ? root.tk.space.clock.markWidth : 0; color: root.c ? root.c.clockAccent : "transparent" }
                Rectangle { anchors { top: parent.top; bottom: parent.bottom; right: parent.right } width: root.tk ? root.tk.space.clock.markWidth : 0; color: root.c ? root.c.clockAccent : "transparent" }
            }
        }

        // ---- the pass plate (primary screen only)
        Plate {
            visible: root.primary
            width: parent.width
            color: root.c ? root.c.panel : "transparent"
            border.color: !root.c ? "transparent" : root.out || root.failed ? root.c.critical : root.wrong ? root.c.warning : root.c.plateBorder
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
                    Rectangle {
                        width: pass.width
                        height: root.tk ? root.tk.space.dialog.fieldHeight : 0
                        radius: root.tk ? root.tk.radius.small : 0
                        color: root.c ? root.c.plateRecess : "transparent"
                        opacity: root.d.canSubmit ? 1 : (root.tk ? root.tk.space.panel.disabledOpacity : 1)
                        border.width: !root.tk ? 0 : root.ui.fieldFocused ? root.tk.space.panel.focusRing : root.tk.border.row
                        border.color: !root.c ? "transparent" : root.wrong ? root.c.warning : root.out || root.failed ? root.c.critical : root.ui.fieldFocused ? root.c.focus : root.c.panelItemBorder
                        Item { id: fieldSlot; anchors.fill: parent }
                        BText {
                            visible: root.ui.empty
                            anchors { left: parent.left; leftMargin: root.tk ? root.tk.space.dialog.fieldPadX : 0; verticalCenter: parent.verticalCenter }
                            role: "mono"; size: "code"
                            color: root.c ? root.c.panelSub : "transparent"
                            text: root.st === "checking" ? "CHECKING…" : (root.d.prompt || "PASSWORD").toUpperCase()
                        }
                        Rectangle {   // Caps Lock, inside the field's right end
                            visible: root.d.caps === "on"
                            anchors { right: parent.right; rightMargin: root.sp ? root.sp.capsPadX : 0; verticalCenter: parent.verticalCenter }
                            width: caps.implicitWidth + (root.sp ? root.sp.capsPadX + root.sp.capsPadX : 0)
                            height: caps.implicitHeight + (root.tk ? root.tk.space.row.tagPadY + root.tk.space.row.tagPadY : 0)
                            radius: root.tk ? root.tk.radius.small : 0
                            color: root.c ? root.c.warning : "transparent"
                            BText { id: caps; anchors.centerIn: parent; role: "mono"; size: "rowTag"; color: root.c ? root.c.warningInk : "transparent"; text: "CAPS" }
                        }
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
