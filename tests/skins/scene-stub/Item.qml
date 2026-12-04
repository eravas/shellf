import QtQuick

// scene-stub's view of any component: its label on a flat tile. Implements the region
// protocol (Stage 10b): hidden, preferredLength (view → host); compact, edge (host → view).
// Click: the primary action, else the popover; right click: the popover.
// options.tall (scene-stub-inbar): components drawn three times as long (a tall module).
Item {
    id: root
    required property var contract
    property var bar: null
    property var barWindow: null
    property var skin: null
    property bool compact: false
    property string edge: "left"

    readonly property bool hidden: contract.state === "absent" || contract.state === "empty"
    readonly property var host: bar ?? barWindow
    readonly property var options: host && host.skinHost.manifest ? host.skinHost.manifest.options : ({})
    readonly property bool tall: (options.tall ?? []).includes(contract.name)
    readonly property real preferredLength: (compact ? 22 : 30) * (tall ? 3 : 1)
    visible: !hidden
    implicitHeight: preferredLength

    Rectangle {
        anchors.fill: parent
        anchors.margins: 2
        color: root.contract.level === "normal" ? "#2f5d50" : "#8a5a1f"
        Text {
            anchors.centerIn: parent
            width: parent.width - 2
            horizontalAlignment: Text.AlignHCenter
            text: root.compact ? root.contract.label.slice(0, 2) : root.contract.label
            color: "#e8f0ec"
            font.pixelSize: 11
            elide: Text.ElideRight
        }
    }
    MouseArea {
        anchors.fill: parent
        enabled: root.host !== null
        acceptedButtons: Qt.LeftButton | Qt.RightButton
        onClicked: (m) => {
            const a = (root.contract.actions ?? []).find(x => x.role === "primary" && x.enabled);
            if (m.button === Qt.LeftButton && a) root.contract.invoke(a.id, a.arg);
            else root.host.togglePopover(root.contract.name);
        }
    }
}
