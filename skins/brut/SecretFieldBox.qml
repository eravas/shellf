pragma ComponentBehavior: Bound

import QtQuick

// Shared password field chrome for Lock.qml and Greeter.qml: hosts SecretField via
// secretSlot while drawing focus/warning/critical border rings, placeholder, and CAPS pill.
Rectangle {
    id: root
    property bool canSubmit: true
    property bool fieldFocused: false
    property bool empty: true
    property bool warningState: false
    property bool errorState: false
    property bool capsOn: false
    property string placeholder: "PASSWORD"

    readonly property var tk: Tokens.ok ? Tokens.t : null
    readonly property var sp: tk ? tk.space.lock : null
    readonly property var dlg: tk ? tk.space.dialog : null
    readonly property var c: tk ? tk.color : null
    readonly property alias secretSlot: fieldSlot

    height: dlg ? dlg.fieldHeight : 0
    radius: tk ? tk.radius.small : 0
    color: c ? c.plateRecess : "transparent"
    opacity: canSubmit ? 1 : (tk ? tk.space.panel.disabledOpacity : 1)
    border.width: !tk ? 0 : fieldFocused ? tk.space.panel.focusRing : tk.border.row
    border.color: !c ? "transparent"
        : warningState ? c.warning
        : errorState ? c.critical
        : fieldFocused ? c.focusAccent
        : c.panelItemBorder

    Item {
        id: fieldSlot
        anchors.fill: parent
    }
    BText {
        visible: root.empty
        anchors {
            left: parent.left
            leftMargin: root.dlg ? root.dlg.fieldPadX : 0
            verticalCenter: parent.verticalCenter
        }
        role: "mono"; size: "code"
        color: root.c ? root.c.panelSub : "transparent"
        text: root.placeholder
    }
    Rectangle {
        visible: root.capsOn
        anchors {
            right: parent.right
            rightMargin: root.sp ? root.sp.capsPadX : 0
            verticalCenter: parent.verticalCenter
        }
        width: caps.implicitWidth + (root.sp ? root.sp.capsPadX + root.sp.capsPadX : 0)
        height: caps.implicitHeight + (root.tk ? root.tk.space.row.tagPadY + root.tk.space.row.tagPadY : 0)
        radius: root.tk ? root.tk.radius.small : 0
        color: root.c ? root.c.warning : "transparent"
        BText {
            id: caps
            anchors.centerIn: parent
            role: "mono"; size: "rowTag"
            color: root.c ? root.c.warningInk : "transparent"
            text: "CAPS"
        }
    }
}
