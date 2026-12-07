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
    readonly property bool horizontal: edge === "top" || edge === "bottom"
    property bool expanded: false
    readonly property bool expandedOverlay: true
    readonly property var expandFrom: ({ x: plate.x, y: plate.y, width: plate.width, height: plate.height })
    readonly property var d: contract.detail ?? ({})
    readonly property bool hidden: contract.state === "absent"
    readonly property real preferredLength: Math.ceil(horizontal ? plate.implicitWidth : plate.implicitHeight)
    implicitWidth: horizontal ? preferredLength : width
    implicitHeight: horizontal ? height : preferredLength
    visible: !hidden

    readonly property var sp: Tokens.ok ? Tokens.t.space.workspace : null
    readonly property var c: Tokens.ok ? Tokens.t.color : null
    readonly property real pad: Tokens.ok ? Tokens.pick(Tokens.t.space.barPad, compact) : 0
    readonly property int count: d.slotCount ?? 0
    readonly property int shownCount: compact && sp ? Math.min(count, sp.compactMax) : count
    readonly property int columns: horizontal ? Math.max(1, shownCount) : (sp ? Tokens.pick(sp.columns, compact) : 1)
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
        fill: "alt"
        basePattern: Tokens.ok ? Tokens.t.decor.workspacePattern : "none"
        basePatternColor: root.c ? root.c.altFillInk : "transparent"

        Item {
            readonly property real wsPad: root.sp ? Tokens.pick(root.sp.pad, root.compact) : 0
            readonly property real wsGap: root.sp ? Tokens.pick(root.sp.gap, root.compact) : 0
            readonly property bool hasMore: root.compact && root.count > root.shownCount
            width: root.horizontal ? implicitWidth : parent.width
            implicitWidth: root.horizontal
                ? ((root.count > 0 ? grid.implicitWidth + (hasMore ? moreText.implicitWidth + wsGap : 0) : stateText.implicitWidth) + wsPad + wsPad)
                : parent.width
            height: root.horizontal ? parent.height : implicitHeight
            implicitHeight: root.horizontal ? parent.height : ((root.count > 0 ? grid.implicitHeight : stateText.implicitHeight) + wsPad + wsPad)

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
                anchors {
                    left: parent.left; top: parent.top; bottom: parent.bottom
                    right: root.horizontal ? undefined : parent.right
                    margins: parent.wsPad
                }
                columns: root.columns
                spacing: parent.wsGap
                Repeater {
                    model: root.shownCount
                    Slot {
                        required property int index
                        width: root.horizontal
                            ? (root.sp ? Tokens.pick(root.sp.horizontalSlotWidth, root.compact) : 0)
                            : Math.floor((grid.width - grid.spacing * (root.columns - 1)) / root.columns)
                        height: root.horizontal
                            ? grid.height
                            : (root.sp ? Tokens.pick(root.sp.slotHeight, root.compact) : 0)
                        number: index + 1
                        slotState: root.stateOf(index + 1)
                        action: root.act(index + 1)
                        onActivated: if (action && action.enabled) root.contract.invoke(action.id, action.arg)
                    }
                }
            }
            BText {
                id: moreText
                visible: parent.hasMore
                anchors {
                    right: parent.right
                    bottom: root.horizontal ? undefined : parent.bottom
                    verticalCenter: root.horizontal ? parent.verticalCenter : undefined
                    rightMargin: parent.wsPad
                }
                role: "mono"; size: "code"
                color: root.c ? root.c.altFillInk : "transparent"
                text: `+${root.count - root.shownCount}`
            }
        }
    }
}
