pragma ComponentBehavior: Bound

import QtQuick

// System tray collapsed preview: a few item icons + "+N" for the rest. Click expands in place.
// Shrinks down to 1 icon + "+N" (hiding strip) when budgeted by bar overflow.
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
    readonly property var items: contract.detail.items ?? []
    readonly property bool failed: contract.state === "error" || contract.state === "unavailable"
    readonly property bool hidden: !failed && items.length === 0
    visible: !hidden
    readonly property var tk: Tokens.ok ? Tokens.t : null
    readonly property var sp: tk ? tk.space.tray : null
    readonly property var spStrip: tk ? tk.space.strip : null
    readonly property var c: tk ? tk.color : null
    readonly property real pad: tk ? Tokens.pick(tk.space.barPad, compact) : 0
    readonly property real trPad: sp ? sp.pad : 0
    readonly property real trGap: sp ? sp.gap : 0
    readonly property real cellSz: sp ? sp.cell : 0
    readonly property var stripCode: tk && tk.codes.strip ? (tk.codes.strip.tray ?? null) : null
    readonly property int maxShown: sp ? Math.min(items.length, Tokens.pick(sp.preview, compact)) : 0
    readonly property real stripExtra: spStrip && tk ? ((horizontal ? spStrip.horizontalWidth : spStrip.height) + tk.border.divider) : 0
    readonly property real edgeW: !failed && contract.level !== "normal" && tk ? Tokens.pick(tk.edge, compact) : 0

    function lengthFor(n, withStrip) {
        const chrome = plate.inset + plate.inset + (withStrip ? stripExtra : 0) + trPad + trPad;
        if (failed) return Math.ceil(chrome + (horizontal ? why.implicitWidth : why.implicitHeight));
        const hasMore = items.length > n;
        if (horizontal) {
            const iconsW = n * cellSz + Math.max(0, n - 1) * trGap;
            const moreW = hasMore ? trGap + moreMeasure.implicitWidth : 0;
            return Math.ceil(chrome + edgeW + iconsW + moreW);
        }
        return Math.ceil(chrome + Math.max(cellSz, hasMore ? moreMeasure.implicitHeight : 0));
    }

    readonly property real preferredLength: lengthFor(maxShown, !compact)
    readonly property real minLength: items.length > 0 && !failed ? lengthFor(1, false) : lengthFor(maxShown, false)
    readonly property bool condensed: !compact && maxLength > 0 && maxLength < preferredLength
    readonly property bool isCompact: compact || condensed
    readonly property int shown: {
        if (failed || maxShown <= 1 || maxLength <= 0) return maxShown;
        for (let k = maxShown; k >= 1; k--) {
            if (lengthFor(k, !isCompact) <= maxLength) return k;
        }
        return 1;
    }
    readonly property int more: items.length - shown
    implicitWidth: horizontal ? Math.ceil(plate.implicitWidth) : 0
    implicitHeight: horizontal ? 0 : Math.ceil(plate.implicitHeight)

    BText {
        id: moreMeasure
        visible: false
        role: "mono"; size: "code"; weight: "bold"
        text: "+9"   // token-lint: allow (stable +N measurement width)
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
        Item {
            implicitWidth: root.horizontal ? Math.ceil((root.failed ? why.implicitWidth : content.implicitWidth) + root.trPad + root.trPad) : 0
            implicitHeight: root.horizontal ? 0 : Math.ceil((root.failed ? why.implicitHeight : content.implicitHeight) + root.trPad + root.trPad)
            width: root.horizontal ? implicitWidth : parent.width
            height: root.horizontal ? parent.height : implicitHeight
            SurfaceFill {
                visible: !root.failed && root.contract.level !== "normal"
                anchors { left: parent.left; top: parent.top; bottom: parent.bottom }
                width: root.tk ? Tokens.pick(root.tk.edge, root.isCompact) : 0
                topLeftRadius: plate.radius
                bottomLeftRadius: plate.radius
                fillColor: root.c ? root.c.notice : "transparent"
                pattern: root.tk ? root.tk.decor.indicator.notice : "none"
                patternColor: root.c ? root.c.noticeInk : "transparent"
            }
            BText {
                id: why
                visible: root.failed
                anchors.centerIn: parent
                role: "mono"; size: "code"
                color: root.c ? root.c.critical : "transparent"
                text: root.tk ? (root.contract.state === "error" ? root.tk.codes.words.error : root.tk.codes.words.unavailable) : ""
            }
            Grid {
                id: content
                readonly property real edgeW: root.contract.level !== "normal" && root.tk ? Tokens.pick(root.tk.edge, root.isCompact) : 0
                visible: !root.failed
                anchors.centerIn: parent
                anchors.horizontalCenterOffset: edgeW / 2   // token-lint: allow (half the edge)
                columns: root.horizontal || !root.isCompact ? 2 : 1   // token-lint: allow (icons then count)
                spacing: root.trGap
                horizontalItemAlignment: Grid.AlignHCenter
                verticalItemAlignment: Grid.AlignVCenter
                TrayGrid {
                    contract: root.contract
                    edge: root.edge
                    items: root.items.slice(0, root.shown)
                    columns: Math.max(1, root.shown)
                    spacing: root.trGap
                    cell: root.cellSz
                    icon: root.sp ? root.sp.icon : 0
                }
                BText {
                    visible: root.more > 0
                    role: "mono"; size: "code"; weight: "bold"
                    color: root.c ? root.c.ink : "transparent"
                    text: `+${root.more}`
                }
            }
        }
    }
}
