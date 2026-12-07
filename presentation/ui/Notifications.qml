import QtQuick

// Notifications tile: bell + MSG + count/DND/OFF/ERR badge.
// Collapses to compact (badge-only, no strip) when budgeted by bar overflow.
Item {
    id: root
    required property var contract
    property var tile: null
    property var bar: null
    property bool compact: false
    property string edge: "left"
    readonly property bool horizontal: edge === "top" || edge === "bottom"
    property bool expanded: false
    property real maxLength: 0
    readonly property bool expandedOverlay: true
    readonly property var expandFrom: ({ x: plate.x, y: plate.y, width: plate.width, height: plate.height })
    readonly property var d: contract.detail ?? ({})
    readonly property bool hidden: contract.state === "absent" || contract.state === "off"
    visible: !hidden
    readonly property var tk: Tokens.ok ? Tokens.t : null
    readonly property var sp: tk ? tk.space.notifications : null
    readonly property var spStrip: tk ? tk.space.strip : null
    readonly property var c: tk ? tk.color : null
    readonly property real pad: tk ? Tokens.pick(tk.space.barPad, compact) : 0
    readonly property var w: tk ? tk.codes.words : ({})
    readonly property var stripCode: tk && tk.codes.strip ? (tk.codes.strip.notifications ?? null) : null
    readonly property string tag: contract.state === "error" ? w.error : contract.state === "unavailable" ? w.unavailable : contract.state === "off" ? w.off
        : d.dnd ? w.dnd : String(d.count ?? 0).padStart(2, "0")   // token-lint: allow (two digits)

    readonly property real hPad: sp ? sp.horizontalPadX : 0
    readonly property real countW: countMeasure.implicitWidth + (sp ? sp.countPadX + sp.countPadX : 0)
    readonly property real labelW: (sp ? sp.icon + sp.iconGap : 0) + wordMeasure.implicitWidth
    readonly property real stripExtra: spStrip && tk ? ((horizontal ? spStrip.horizontalWidth : spStrip.height) + tk.border.divider) : 0
    readonly property real fullLen: horizontal
        ? Math.ceil(plate.inset + plate.inset + (compact ? 0 : stripExtra)
            + (compact ? (tk ? Tokens.pick(tk.edge, true) : 0) + countW + hPad : (sp ? sp.padLeft : 0) + labelW + hPad + countW) + hPad)
        : Math.ceil(plate.inset + plate.inset + (compact ? 0 : stripExtra) + (sp ? sp.height : 0))
    readonly property real minLen: horizontal
        ? Math.ceil(plate.inset + plate.inset + (tk ? Tokens.pick(tk.edge, true) : 0) + countW + hPad + hPad)
        : Math.ceil(plate.inset + plate.inset + (sp ? sp.height : 0))
    readonly property real preferredLength: fullLen
    readonly property real minLength: minLen
    readonly property bool condensed: !compact && maxLength > 0 && maxLength < preferredLength
    readonly property bool isCompact: compact || condensed
    implicitWidth: horizontal ? Math.ceil(plate.implicitWidth) : 0
    implicitHeight: horizontal ? 0 : Math.ceil(plate.implicitHeight)

    BText {
        id: wordMeasure
        visible: false
        role: "ui"; size: "word"
        text: root.w.notifications ?? ""
    }
    BText {
        id: countMeasure
        visible: false
        role: root.tag === String(root.d.count ?? 0).padStart(2, "0") ? "ui" : "mono"   // token-lint: allow (two digits)
        size: root.tag === String(root.d.count ?? 0).padStart(2, "0") ? "count" : "rowTag"   // token-lint: allow (two digits)
        text: root.tag
    }

    Press { host: root.bar; contract: root.contract; tileId: root.tile ? root.tile.id : "" }
    Plate {
        id: plate
        x: root.horizontal ? 0 : root.pad
        y: root.horizontal ? root.pad : 0
        width: root.horizontal ? implicitWidth : Math.max(0, parent.width - root.pad - root.pad)
        height: root.horizontal ? Math.max(0, parent.height - root.pad - root.pad) : implicitHeight
        horizontal: root.horizontal
        compact: root.isCompact
        tile: root.tile
        stripIndex: root.stripCode ? root.stripCode[0] : ""
        stripTag: root.stripCode ? root.stripCode[1] : ""
        clip: true
        Item {
            readonly property real edgeW: root.tk ? Tokens.pick(root.tk.edge, root.isCompact) : 0
            readonly property real hPad: root.hPad
            implicitWidth: root.horizontal
                ? Math.ceil((root.isCompact ? edgeW + root.countW + hPad : (root.sp ? root.sp.padLeft : 0) + labelRow.implicitWidth + hPad + root.countW) + hPad)
                : 0
            implicitHeight: root.horizontal ? 0 : (root.sp ? root.sp.height : 0)
            width: root.horizontal ? implicitWidth : parent.width
            height: root.horizontal ? parent.height : (root.sp ? root.sp.height : 0)
            SurfaceFill {
                anchors { left: parent.left; top: parent.top; bottom: parent.bottom }
                width: parent.edgeW
                topLeftRadius: plate.radius
                bottomLeftRadius: plate.radius
                fillColor: !root.c ? "transparent" : root.contract.state === "error" ? root.c.critical : root.c.notice
                pattern: !root.tk ? "none" : root.contract.state === "error" ? root.tk.decor.indicator.error : root.tk.decor.indicator.notice
                patternColor: !root.c ? "transparent" : root.contract.state === "error" ? root.c.criticalInk : root.c.noticeInk
            }
            Row {
                id: labelRow
                visible: !root.isCompact
                anchors { left: parent.left; leftMargin: root.sp ? root.sp.padLeft : 0; verticalCenter: parent.verticalCenter }
                spacing: root.sp ? root.sp.iconGap : 0
                Icon { anchors.verticalCenter: parent.verticalCenter; name: "notifications"; size: root.sp ? root.sp.icon : 0; ink: root.c ? root.c.ink : "transparent" }
                BText { role: "ui"; size: "word"; color: root.c ? root.c.ink : "transparent"; text: root.w.notifications ?? "" }
            }
            Rectangle {
                id: countBox
                readonly property real edgeW: parent.edgeW
                anchors {
                    verticalCenter: parent.verticalCenter
                    right: root.isCompact ? undefined : parent.right
                    rightMargin: root.horizontal ? parent.hPad : (root.sp ? root.sp.padRight : 0)
                    horizontalCenter: root.isCompact ? parent.horizontalCenter : undefined
                    horizontalCenterOffset: edgeW / 2   // token-lint: allow (half the edge)
                }
                width: root.horizontal
                    ? root.countW
                    : Math.min(root.countW, Math.max(0, parent.width - edgeW - edgeW))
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
