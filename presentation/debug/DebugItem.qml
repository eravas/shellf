import QtQuick

// Generic debug view of any Contract: the label, then the state, with a level marker.
// Plain text on purpose; no styling decisions live here. Sizes are for legibility only:
// readable at arm's length on a 1366×768 laptop panel with the default 56 px bar.
//
// Input, driven only by the contract's actions and their roles (when `bar` is given):
//   left click: the "primary" action if it is enabled (volume: mute), else the popover
//   right click: the popover          wheel: the "up" / "down" actions, one per notch
Item {
    id: root
    required property var contract
    // Host → view (Bar.qml, the region protocol): set and kept current by the host.
    property bool compact: false
    property string edge: "left"
    property var bar: null   // the Bar, for the popover; null when embedded (TrayDebug)

    readonly property string marker: ({ normal: "", notice: "*", warning: "!", critical: "!!" })[contract.level] ?? "?"
    implicitHeight: col.implicitHeight

    // Its own white ground: debug is the fallback for any mode, and must stay readable on a
    // dark bar too.
    Rectangle {
        anchors.fill: parent
        color: "white"
    }

    function roleAction(role) {
        return (root.contract.actions ?? []).find(a => a.role === role && a.enabled) ?? null;
    }

    Column {
        id: col
        width: root.width
        Text {
            width: root.width
            horizontalAlignment: Text.AlignHCenter
            text: root.marker + root.contract.label
            textFormat: Text.PlainText
            font.pixelSize: 16
            font.bold: true
            wrapMode: Text.WrapAnywhere
            maximumLineCount: 3
            elide: Text.ElideRight
        }
        Text {
            width: root.width
            horizontalAlignment: Text.AlignHCenter
            text: root.contract.state
            textFormat: Text.PlainText
            font.pixelSize: 11
            wrapMode: Text.WrapAnywhere
            maximumLineCount: 2
            opacity: 0.7
        }
    }

    MouseArea {
        anchors.fill: parent
        enabled: root.bar !== null
        acceptedButtons: Qt.LeftButton | Qt.RightButton
        property real notches: 0   // touchpads send small deltas; act per 120 (one notch)

        onClicked: (m) => {
            const p = root.roleAction("primary");
            if (m.button === Qt.LeftButton && p) root.contract.invoke(p.id, p.arg);
            else root.bar.togglePopover(root.contract.name);
        }
        onWheel: (w) => {
            notches += w.angleDelta.y;
            while (Math.abs(notches) >= 120) {
                const a = root.roleAction(notches > 0 ? "up" : "down");
                notches -= Math.sign(notches) * 120;
                if (a) root.contract.invoke(a.id, a.arg);
            }
        }
    }
}
