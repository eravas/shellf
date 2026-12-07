pragma ComponentBehavior: Bound

import QtQuick

// The workspace tile on altFill: one slot per configured workspace, 3 columns (2 in compact).
// A slot's state comes from the contract's detail: current, urgent, occupied, else empty.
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
    readonly property bool hidden: contract.state === "absent"
    readonly property real preferredLength: Math.ceil(plate.implicitHeight)
    implicitHeight: preferredLength
    visible: !hidden

    readonly property var sp: Tokens.ok ? Tokens.t.space.workspace : null
    readonly property var c: Tokens.ok ? Tokens.t.color : null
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

    Press { host: root.bar; contract: root.contract; tileId: root.tile ? root.tile.id : "" }
    Plate {
        id: plate
        anchors { left: parent.left; right: parent.right; leftMargin: root.pad; rightMargin: root.pad }
        compact: root.compact
        tile: root.tile
        fill: "alt"
        basePattern: Tokens.ok ? Tokens.t.decor.workspacePattern : "none"
        basePatternColor: root.c ? root.c.altFillInk : "transparent"

        Item {
            width: parent.width
            height: implicitHeight
            implicitHeight: (root.count > 0 ? grid.implicitHeight : stateText.implicitHeight) + (root.sp ? Tokens.pick(root.sp.pad, root.compact) + Tokens.pick(root.sp.pad, root.compact) : 0)

            BText {
                id: stateText
                visible: root.count === 0
                anchors.centerIn: parent
                role: "mono"; size: "code"
                color: root.c ? root.c.altFillInk : "transparent"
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
                        width: Math.floor((grid.width - grid.spacing * (root.columns - 1)) / root.columns)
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
                color: root.c ? root.c.altFillInk : "transparent"
                text: `+${root.count - root.shownCount}`
            }
        }
    }
}
