pragma ComponentBehavior: Bound

import QtQuick

// System tray collapsed preview: a few item icons + "+N" for the rest. Click expands in place.
Item {
    id: root
    required property var contract
    property var tile: null
    property var bar: null
    property bool compact: false
    property string edge: "left"
    readonly property bool horizontal: edge === "top" || edge === "bottom"
    property bool expanded: false
    readonly property bool expandedOverlay: true
    readonly property var expandFrom: ({ x: plate.x, y: plate.y, width: plate.width, height: plate.height })
    readonly property var items: contract.detail.items ?? []
    readonly property bool failed: contract.state === "error" || contract.state === "unavailable"
    readonly property bool hidden: !failed && items.length === 0
    readonly property real preferredLength: Math.ceil(horizontal ? plate.implicitWidth : plate.implicitHeight)
    implicitWidth: horizontal ? preferredLength : width
    implicitHeight: horizontal ? height : preferredLength
    visible: !hidden
    readonly property var tk: Tokens.ok ? Tokens.t : null
    readonly property var sp: tk ? tk.space.tray : null
    readonly property var c: tk ? tk.color : null
    readonly property real pad: tk ? Tokens.pick(tk.space.barPad, compact) : 0
    readonly property int shown: sp ? Math.min(items.length, Tokens.pick(sp.preview, compact)) : 0
    readonly property int more: items.length - shown

    Press { host: root.bar; contract: root.contract; tileId: root.tile ? root.tile.id : "" }
    Plate {
        id: plate
        anchors {
            left: root.horizontal ? undefined : parent.left
            right: root.horizontal ? undefined : parent.right
            top: root.horizontal ? parent.top : undefined
            bottom: root.horizontal ? parent.bottom : undefined
            leftMargin: root.horizontal ? 0 : root.pad
            rightMargin: root.horizontal ? 0 : root.pad
            topMargin: root.horizontal ? root.pad : 0
            bottomMargin: root.horizontal ? root.pad : 0
        }
        horizontal: root.horizontal
        compact: root.compact
        tile: root.tile
        Item {
            width: root.horizontal ? implicitWidth : parent.width
            implicitWidth: root.horizontal ? Math.ceil((root.failed ? why.implicitWidth : content.implicitWidth) + (root.sp ? root.sp.pad + root.sp.pad : 0)) : parent.width
            height: root.horizontal ? parent.height : implicitHeight
            implicitHeight: root.horizontal ? parent.height : Math.ceil((root.failed ? why.implicitHeight : content.implicitHeight) + (root.sp ? root.sp.pad + root.sp.pad : 0))
            SurfaceFill {
                visible: !root.failed && root.contract.level !== "normal"
                anchors { left: parent.left; top: parent.top; bottom: parent.bottom }
                width: root.tk ? Tokens.pick(root.tk.edge, root.compact) : 0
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
                readonly property real edgeW: root.contract.level !== "normal" && root.tk ? Tokens.pick(root.tk.edge, root.compact) : 0
                visible: !root.failed
                anchors.centerIn: parent
                anchors.horizontalCenterOffset: edgeW / 2   // token-lint: allow (half the edge)
                columns: root.horizontal || !root.compact ? 2 : 1   // token-lint: allow (icons then count)
                spacing: root.sp ? root.sp.gap : 0
                horizontalItemAlignment: Grid.AlignHCenter
                verticalItemAlignment: Grid.AlignVCenter
                TrayGrid {
                    contract: root.contract
                    edge: root.edge
                    items: root.items.slice(0, root.shown)
                    columns: Math.max(1, root.shown)
                    spacing: root.sp ? root.sp.gap : 0
                    cell: root.sp ? root.sp.cell : 0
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
