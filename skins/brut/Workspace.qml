pragma ComponentBehavior: Bound

import QtQuick

// The workspace module (CARGO 02 WKS) on its cobalt casing: one slot per configured
// workspace, 3 columns (2 in compact). A slot's state comes from the contract's detail, never
// from the label: current = in activeSlots (several at once on MangoWC), urgent = in
// urgentSlots, occupied = in existingSlots, else empty. Each slot shows its 5×5 glyph in the
// state's ink. Click: the slot's `activate` action, if enabled.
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
    readonly property bool hidden: contract.state === "absent"
    readonly property real preferredLength: Math.ceil(plate.implicitHeight)   // whole pixels: crisp borders below
    implicitHeight: preferredLength
    visible: !hidden

    readonly property var sp: Tokens.ok ? Tokens.t.space.workspace : null
    readonly property real pad: Tokens.ok ? Tokens.pick(Tokens.t.space.barPad, compact) : 0
    readonly property int count: d.slotCount ?? 0
    readonly property int shownCount: compact && sp ? Math.min(count, sp.compactMax) : count
    readonly property int columns: sp ? Tokens.pick(sp.columns, compact) : 1
    readonly property var active: d.activeSlots ?? []
    readonly property var urgent: d.urgentSlots ?? []
    readonly property var existing: d.existingSlots ?? []
    function stateOf(n) {
        if (urgent.includes(n)) return "urgent";
        if (active.includes(n)) return "current";
        return existing.includes(n) ? "occupied" : "empty";
    }
    function act(n) { return (contract.actions ?? []).find(a => a.id === "activate" && a.arg && a.arg.slot === n) ?? null; }

    Press { host: root.bar ?? root.barWindow; contract: root.contract }
    Plate {
        id: plate
        anchors { left: parent.left; right: parent.right; leftMargin: root.pad; rightMargin: root.pad }
        compact: root.compact
        keepStrip: true
        code: Tokens.ok ? Tokens.t.codes.workspace : null
        color: Tokens.ok ? Tokens.t.color.workspace : "transparent"
        border.color: Tokens.ok ? Tokens.t.color.workspaceBorder : "transparent"

        Item {
            width: parent.width
            height: implicitHeight
            implicitHeight: (root.count > 0 ? grid.implicitHeight : stateText.implicitHeight) + (root.sp ? Tokens.pick(root.sp.pad, root.compact) * 2 : 0)   // token-lint: allow (pad on both sides)

            BText {   // no slots: the contract's state, stated (unavailable, error)
                id: stateText
                visible: root.count === 0
                anchors.centerIn: parent
                role: "mono"; size: "code"
                color: Tokens.ok ? Tokens.t.color.noticeInk : "transparent"
                text: Tokens.ok ? (root.contract.state === "error" ? Tokens.t.codes.words.error : root.contract.state === "unavailable" ? Tokens.t.codes.words.unavailable : root.contract.label) : ""
            }
            Grid {
                id: grid
                visible: root.count > 0
                anchors { fill: parent; margins: root.sp ? Tokens.pick(root.sp.pad, root.compact) : 0 }
                columns: root.columns
                spacing: root.sp ? Tokens.pick(root.sp.gap, root.compact) : 0
                Repeater {
                    model: root.shownCount
                    Slot {
                        required property int index
                        width: Math.floor((grid.width - grid.spacing * (root.columns - 1)) / root.columns)   // whole pixels
                        height: root.sp ? Tokens.pick(root.sp.slotHeight, root.compact) : 0
                        number: index + 1
                        slotState: root.stateOf(index + 1)
                        action: root.act(index + 1)
                        onActivated: if (action && action.enabled) root.contract.invoke(action.id, action.arg)
                    }
                }
            }
            BText {
                visible: root.compact && root.count > root.shownCount
                anchors { right: parent.right; bottom: parent.bottom; rightMargin: root.sp ? Tokens.pick(root.sp.pad, root.compact) : 0 }
                role: "mono"; size: "code"
                color: Tokens.ok ? Tokens.t.color.workspaceStripInk : "transparent"
                text: `+${root.count - root.shownCount}`
            }
        }
    }
}
