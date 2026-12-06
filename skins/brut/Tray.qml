pragma ComponentBehavior: Bound

import QtQuick

// The tray (CARGO 04 TRY), collapsed: a few of the items' icons (tray.preview: 3, 1 in
// compact) and "+N" for the rest, so any number of items fits the bar. A click expands the
// module in place into every icon, with the items' input (Popover.qml, TrayGrid). Hidden
// when there are no items; an error is stated. Attention: the notice edge on the plate (the
// contract's level) and the orange underline on the icon, when it is in the preview.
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
    readonly property var items: contract.detail.items ?? []
    readonly property bool failed: contract.state === "error" || contract.state === "unavailable"
    readonly property bool hidden: !failed && items.length === 0
    readonly property real preferredLength: Math.ceil(plate.implicitHeight)   // whole pixels: crisp borders below
    implicitHeight: preferredLength
    visible: !hidden
    readonly property var sp: Tokens.ok ? Tokens.t.space.tray : null
    readonly property real pad: Tokens.ok ? Tokens.pick(Tokens.t.space.barPad, compact) : 0
    readonly property int shown: sp ? Math.min(items.length, Tokens.pick(sp.preview, compact)) : 0
    readonly property int more: items.length - shown

    Press { host: root.bar ?? root.barWindow; contract: root.contract }
    Plate {
        id: plate
        anchors { left: parent.left; right: parent.right; leftMargin: root.pad; rightMargin: root.pad }
        compact: root.compact
        code: Tokens.ok ? Tokens.t.codes.tray : null
        Item {
            width: parent.width
            height: implicitHeight
            implicitHeight: Math.ceil((root.failed ? why.implicitHeight : content.implicitHeight) + (root.sp ? root.sp.pad * 2 : 0))   // token-lint: allow (pad on both sides)
            RoundTile {   // an item asks for attention: the notice edge
                visible: !root.failed && root.contract.level !== "normal"
                anchors { left: parent.left; top: parent.top; bottom: parent.bottom }
                pattern: "notice"
                radius: "plate"
                compact: root.compact
                bottomOnly: !root.compact
            }
            BText {
                id: why
                visible: root.failed
                anchors.centerIn: parent
                role: "mono"; size: "code"
                color: Tokens.ok ? Tokens.t.color.critical : "transparent"
                text: Tokens.ok ? (root.contract.state === "error" ? Tokens.t.codes.words.error : Tokens.t.codes.words.unavailable) : ""
            }
            Grid {   // the preview and the count; in compact one above the other
                id: content
                readonly property real edgeW: root.contract.level !== "normal" && Tokens.ok ? Tokens.pick(Tokens.t.edge, root.compact) : 0
                visible: !root.failed
                anchors.centerIn: parent
                anchors.horizontalCenterOffset: edgeW / 2   // token-lint: allow (half the edge)
                columns: root.compact ? 1 : 2   // token-lint: allow (icons, then the count: side by side or stacked)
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
                    color: Tokens.ok ? Tokens.t.color.ink : "transparent"
                    text: `+${root.more}`
                }
            }
        }
    }
}
