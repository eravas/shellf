import QtQuick

// Notifications tile: bell + MSG + count/DND/OFF/ERR badge.
Item {
    id: root
    required property var contract
    property var tile: null
    property var bar: null
    property bool compact: false
    property string edge: "left"
    property bool expanded: false
    readonly property bool expandedOverlay: true
    readonly property var expandFrom: ({ x: plate.x, y: plate.y, width: plate.width, height: plate.height })
    readonly property var d: contract.detail ?? ({})
    readonly property bool hidden: contract.state === "absent" || contract.state === "off"
    readonly property real preferredLength: Math.ceil(plate.implicitHeight)
    implicitHeight: preferredLength
    visible: !hidden
    readonly property var tk: Tokens.ok ? Tokens.t : null
    readonly property var sp: tk ? tk.space.notifications : null
    readonly property var c: tk ? tk.color : null
    readonly property real pad: tk ? Tokens.pick(tk.space.barPad, compact) : 0
    readonly property var w: tk ? tk.codes.words : ({})
    readonly property string tag: contract.state === "error" ? w.error : contract.state === "unavailable" ? w.unavailable : contract.state === "off" ? w.off
        : d.dnd ? w.dnd : String(d.count ?? 0).padStart(2, "0")   // token-lint: allow (two digits)

    Press { host: root.bar; contract: root.contract; tileId: root.tile ? root.tile.id : "" }
    Plate {
        id: plate
        anchors { left: parent.left; right: parent.right; leftMargin: root.pad; rightMargin: root.pad }
        compact: root.compact
        tile: root.tile
        clip: true
        Item {
            width: parent.width
            height: root.sp ? root.sp.height : 0
            SurfaceFill {
                anchors { left: parent.left; top: parent.top; bottom: parent.bottom }
                width: root.tk ? Tokens.pick(root.tk.edge, root.compact) : 0
                topLeftRadius: plate.radius
                bottomLeftRadius: plate.radius
                fillColor: !root.c ? "transparent" : root.contract.state === "error" ? root.c.critical : root.c.notice
                pattern: !root.tk ? "none" : root.contract.state === "error" ? root.tk.decor.indicator.error : root.tk.decor.indicator.notice
                patternColor: !root.c ? "transparent" : root.contract.state === "error" ? root.c.criticalInk : root.c.noticeInk
            }
            Row {
                visible: !root.compact
                anchors { left: parent.left; leftMargin: root.sp ? root.sp.padLeft : 0; verticalCenter: parent.verticalCenter }
                spacing: root.sp ? root.sp.iconGap : 0
                Icon { anchors.verticalCenter: parent.verticalCenter; name: "notifications"; size: root.sp ? root.sp.icon : 0; ink: root.c ? root.c.ink : "transparent" }
                BText { role: "ui"; size: "word"; color: root.c ? root.c.ink : "transparent"; text: root.w.notifications ?? "" }
            }
            Rectangle {
                readonly property real edgeW: root.tk ? Tokens.pick(root.tk.edge, root.compact) : 0
                anchors {
                    verticalCenter: parent.verticalCenter
                    right: root.compact ? undefined : parent.right; rightMargin: root.sp ? root.sp.padRight : 0
                    horizontalCenter: root.compact ? parent.horizontalCenter : undefined; horizontalCenterOffset: edgeW / 2   // token-lint: allow (half the edge)
                }
                width: Math.min(count.implicitWidth + (root.sp ? root.sp.countPadX + root.sp.countPadX : 0), parent.width - edgeW - edgeW)
                height: count.implicitHeight + (root.sp ? root.sp.countPadY + root.sp.countPadY : 0)
                radius: root.tk ? root.tk.radius.small : 0
                color: !root.c ? "transparent" : root.contract.state === "error" ? root.c.critical : (root.contract.state === "off" || root.contract.state === "unavailable") ? root.c.fillRecess : root.c.secondaryAccent
                BText {
                    id: count
                    anchors.centerIn: parent
                    role: root.tag === String(root.d.count ?? 0).padStart(2, "0") ? "ui" : "mono"   // token-lint: allow (two digits)
                    size: root.tag === String(root.d.count ?? 0).padStart(2, "0") ? "count" : "rowTag"   // token-lint: allow (two digits)
                    color: !root.c ? "transparent" : (root.contract.state === "off" || root.contract.state === "unavailable") ? root.c.inkMuted : root.c.secondaryAccentInk
                    text: root.tag
                }
            }
        }
    }
}
