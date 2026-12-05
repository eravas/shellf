import QtQuick

// Notifications (CARGO 05 NTF): the stipple edge (notice), a bell and MSG, the count in a
// cobalt tag. Do-not-disturb shows DND; shellf not owning the service shows OFF; error ERR.
Item {
    id: root
    required property var contract
    property var bar: null
    property var barWindow: null
    property var skin: null
    property bool compact: false
    property string edge: "left"
    // Host → view: this module is the open one. View → host: it transforms into its expanded
    // form (the panel starts at its plate, expandFrom, and covers it; the plate fades out).
    property bool expanded: false
    readonly property bool expandedOverlay: true
    readonly property var expandFrom: ({ x: plate.x, y: plate.y, width: plate.width, height: plate.height })
    readonly property var d: contract.detail ?? ({})
    readonly property bool hidden: contract.state === "absent" || contract.state === "off"
    readonly property real preferredLength: Math.ceil(plate.implicitHeight)   // whole pixels: crisp borders below
    implicitHeight: preferredLength
    visible: !hidden
    readonly property var sp: Tokens.ok ? Tokens.t.space.notifications : null
    readonly property var c: Tokens.ok ? Tokens.t.color : null
    readonly property real pad: Tokens.ok ? Tokens.pick(Tokens.t.space.barPad, compact) : 0
    readonly property var w: Tokens.ok ? Tokens.t.codes.words : ({})
    readonly property string tag: contract.state === "error" ? w.error : contract.state === "unavailable" ? w.unavailable : contract.state === "off" ? w.off
        : d.dnd ? w.dnd : String(d.count ?? 0).padStart(2, "0")   // token-lint: allow (two digits)

    Press { host: root.bar ?? root.barWindow; contract: root.contract }
    Plate {
        id: plate
        anchors { left: parent.left; right: parent.right; leftMargin: root.pad; rightMargin: root.pad }
        compact: root.compact
        code: Tokens.ok ? Tokens.t.codes.notifications : null
        clip: true
        Item {
            width: parent.width
            height: root.sp ? root.sp.height : 0
            RoundTile {   // under the strip only the bottom corner rounds; in compact (no strip) both
                anchors { left: parent.left; top: parent.top; bottom: parent.bottom }
                pattern: root.contract.state === "error" ? "error" : "notice"
                radius: "plate"
                compact: root.compact
                bottomOnly: !root.compact
            }
            Row {
                visible: !root.compact
                anchors { left: parent.left; leftMargin: root.sp ? root.sp.padLeft : 0; verticalCenter: parent.verticalCenter }
                spacing: root.sp ? root.sp.iconGap : 0
                Icon { anchors.verticalCenter: parent.verticalCenter; name: "notifications"; size: root.sp ? root.sp.icon : 0; ink: root.c ? root.c.ink : "transparent" }
                BText { role: "ui"; size: "word"; color: root.c ? root.c.ink : "transparent"; text: root.w.notifications ?? "" }
            }
            Rectangle {
                // 96: on the right. Compact: centred in the space right of the edge, never over it.
                readonly property real edgeW: Tokens.ok ? Tokens.pick(Tokens.t.edge, root.compact) : 0
                anchors { verticalCenter: parent.verticalCenter
                    right: root.compact ? undefined : parent.right; rightMargin: root.sp ? root.sp.padRight : 0
                    horizontalCenter: root.compact ? parent.horizontalCenter : undefined; horizontalCenterOffset: edgeW / 2 }   // token-lint: allow (half the edge)
                width: Math.min(count.implicitWidth + (root.sp ? root.sp.countPadX * 2 : 0), parent.width - edgeW - edgeW)   // token-lint: allow (both sides)
                height: count.implicitHeight + (root.sp ? root.sp.countPadY * 2 : 0)   // token-lint: allow (both sides)
                radius: Tokens.ok ? Tokens.t.radius.small : 0
                color: !root.c ? "transparent" : root.contract.state === "error" ? root.c.critical : (root.contract.state === "off" || root.contract.state === "unavailable") ? root.c.plateRecess : root.c.count
                BText {
                    id: count
                    anchors.centerIn: parent
                    role: root.tag === String(root.d.count ?? 0).padStart(2, "0") ? "ui" : "mono"   // token-lint: allow (two digits)
                    size: root.tag === String(root.d.count ?? 0).padStart(2, "0") ? "count" : "rowTag"   // token-lint: allow (two digits)
                    color: !root.c ? "transparent" : (root.contract.state === "off" || root.contract.state === "unavailable") ? root.c.inkMuted : root.c.countInk
                    text: root.tag
                }
            }
        }
    }
}
