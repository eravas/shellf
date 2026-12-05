import QtQuick

// The power button (CARGO's dock action): safety orange, under the dock. Opens the power
// module (lock, suspend, log out, reboot, power off; the contract's confirm step).
Item {
    id: root
    required property var contract
    property var bar: null
    property var barWindow: null
    property var skin: null
    property bool compact: false
    property string edge: "left"
    // Transforms into its expanded form, starting at the button (expandFrom).
    property bool expanded: false
    readonly property bool expandedOverlay: true
    readonly property var expandFrom: ({ x: face.x, y: face.y, width: face.width, height: face.height })
    readonly property bool hidden: contract.state === "absent"
    readonly property var sp: Tokens.ok ? Tokens.t.space.power : null
    readonly property real preferredLength: sp ? sp.gapTop + sp.height : 0
    implicitHeight: preferredLength
    visible: !hidden
    readonly property var c: Tokens.ok ? Tokens.t.color : null
    readonly property real pad: Tokens.ok ? Tokens.pick(Tokens.t.space.barPad, compact) : 0

    Rectangle {
        id: face
        anchors { fill: parent; topMargin: root.sp ? root.sp.gapTop : 0; leftMargin: root.pad; rightMargin: root.pad }
        radius: Tokens.ok ? Tokens.t.radius.plate : 0
        color: !root.c ? "transparent" : root.contract.state === "error" ? root.c.critical : root.c.power
        border.width: Tokens.ok ? Tokens.t.border.plate : 0
        border.color: root.c ? root.c.powerBorder : "transparent"
        Icon { anchors.centerIn: parent; name: "power"; heavy: true; size: root.sp ? root.sp.icon : 0; ink: root.c ? root.c.powerInk : "transparent" }
        Press { host: root.bar ?? root.barWindow; contract: root.contract }
    }
}
