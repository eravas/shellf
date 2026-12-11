import QtQuick

// Notifications tile: bell + MSG + count/DND/ERR badge; hidden while there are none.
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
    // Nothing to read, nothing wrong: no tile, unless its panel is open (SUPER+N), which grows out of it.
    readonly property bool idle: ["ok", "dnd", "loading"].includes(contract.state) && contract.level === "normal" && (d.count ?? 0) === 0
    readonly property bool hidden: contract.state === "absent" || contract.state === "off" || (idle && !expanded)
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
            + (compact ? countW + hPad : (sp ? sp.padLeft : 0) + labelW + hPad + countW) + hPad)
        : Math.ceil(plate.inset + plate.inset + stripExtra + (sp ? sp.height : 0))
    readonly property real minLen: horizontal
        ? Math.ceil(plate.inset + plate.inset + countW + hPad + hPad)
        : Math.ceil(plate.inset + plate.inset + (sp ? sp.height : 0))
    readonly property real preferredLength: fullLen
    readonly property real minLength: minLen
    readonly property bool condensed: maxLength > 0 && maxLength < preferredLength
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
        condensed: root.condensed
        tile: root.tile
        stripIndex: root.stripCode ? root.stripCode[0] : ""
        stripTag: root.stripCode ? root.stripCode[1] : ""
        // Orange while there is something to read; quiet with none, or on do-not-disturb.
        mark: Tokens.strongest([Tokens.markRole(root.contract), (root.d.count ?? 0) > 0 && !root.d.dnd ? "accent" : ""])
        clip: true
        Item {
            readonly property real hPad: root.hPad
            implicitWidth: root.horizontal
                ? Math.ceil((root.isCompact ? root.countW + hPad : (root.sp ? root.sp.padLeft : 0) + labelRow.implicitWidth + hPad + root.countW) + hPad)
                : 0
            implicitHeight: root.horizontal ? 0 : (root.sp ? root.sp.height : 0)
            width: root.horizontal ? implicitWidth : parent.width
            height: root.horizontal ? parent.height : (root.sp ? root.sp.height : 0)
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
                // Not by anchors: for a moment both the right and the centre would hold, which stretches it for good.
                anchors.verticalCenter: parent.verticalCenter
                x: root.isCompact ? Math.round((parent.width - width) / 2)   // token-lint: allow (centred)
                    : parent.width - width - (root.horizontal ? parent.hPad : root.sp ? root.sp.padRight : 0)
                width: root.horizontal
                    ? root.countW
                    : Math.min(root.countW, parent.width - (plate.showStrip && root.sp ? root.sp.padRight + root.sp.padRight : 0))
                height: count.implicitHeight + (root.sp ? root.sp.countPadY + root.sp.countPadY : 0)
                radius: root.tk ? root.tk.radius.small : 0
                color: !root.c ? "transparent" : plate.filled ? root.c.transparent : root.contract.state === "error" ? root.c.critical : (root.contract.state === "off" || root.contract.state === "unavailable") ? root.c.recess : root.c.accent
                BText {
                    id: count
                    anchors.centerIn: parent
                    role: root.tag === String(root.d.count ?? 0).padStart(2, "0") ? "ui" : "mono"   // token-lint: allow (two digits)
                    size: root.tag === String(root.d.count ?? 0).padStart(2, "0") ? "count" : "rowTag"   // token-lint: allow (two digits)
                    color: !root.c ? "transparent" : plate.filled ? plate.bodyInk : (root.contract.state === "off" || root.contract.state === "unavailable") ? root.c.inkMuted : root.c.accentInk
                    text: root.tag
                }
            }
        }
    }
}
