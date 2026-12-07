pragma ComponentBehavior: Bound

import QtQuick

// The workspace tile on altFill: shows active/urgent/occupied workspaces up to the
// configured collapsed limit (or compactMax in compact mode), shrinking down to a minimum
// of 1 slot + "+N" when the bar runs out of room after decor tiles collapse.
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
    readonly property bool hidden: contract.state === "absent"
    visible: !hidden

    readonly property var sp: Tokens.ok ? Tokens.t.space.workspace : null
    readonly property var c: Tokens.ok ? Tokens.t.color : null
    readonly property var stripCode: Tokens.ok && Tokens.t.codes.strip ? (Tokens.t.codes.strip.workspaces ?? null) : null
    readonly property real pad: Tokens.ok ? Tokens.pick(Tokens.t.space.barPad, compact) : 0
    readonly property real wsPad: sp ? Tokens.pick(sp.pad, compact) : 0
    readonly property real wsGap: sp ? Tokens.pick(sp.gap, compact) : 0
    readonly property int count: d.slotCount ?? 0
    readonly property int collapsedMax: d.collapsedMax ?? count
    readonly property int maxVisible: compact && sp ? Math.min(collapsedMax, sp.compactMax) : collapsedMax
    readonly property var active: d.activeSlots ?? []
    readonly property var urgent: d.urgentSlots ?? []
    readonly property var existing: d.existingSlots ?? []

    // All active, urgent, or occupied workspaces sorted ascending.
    readonly property var candidateSlots: {
        const seen = {};
        const all = [];
        for (const list of [active, urgent, existing]) {
            for (let i = 0; i < list.length; i++) {
                const n = list[i];
                if (!seen[n]) {
                    seen[n] = true;
                    all.push(n);
                }
            }
        }
        all.sort((a, b) => a - b);
        return all;
    }

    readonly property int vCols: sp ? Math.max(1, Tokens.pick(sp.columns, compact)) : 1
    readonly property real slotLen: sp ? Tokens.pick(horizontal ? sp.horizontalSlotWidth : sp.slotHeight, compact) : 0
    readonly property real chromeLen: plate.inset + plate.inset
        + (plate.showStrip ? (horizontal ? plate.stripW : plate.stripH) + plate.divSize : 0)
        + wsPad + wsPad
    readonly property real moreSize: horizontal ? (moreMeasure.implicitWidth + wsGap) : (moreMeasure.implicitHeight + wsGap)

    function lengthForCount(n, hasOverflow) {
        if (n <= 0) return Math.ceil(chromeLen + (horizontal ? stateText.implicitWidth : stateText.implicitHeight));
        const units = horizontal ? n : Math.ceil(n / vCols);
        const body = units * slotLen + Math.max(0, units - 1) * wsGap + (hasOverflow ? moreSize : 0);
        return Math.ceil(chromeLen + body);
    }

    readonly property int desiredCount: Math.min(candidateSlots.length, Math.max(0, maxVisible))
    readonly property real preferredLength: lengthForCount(desiredCount, candidateSlots.length > desiredCount)
    readonly property real minLength: candidateSlots.length > 0 ? lengthForCount(1, candidateSlots.length > 1) : preferredLength

    readonly property int effectiveMaxVisible: {
        if (desiredCount <= 1 || maxLength <= 0) return maxVisible;
        for (let k = desiredCount; k >= 1; k--) {
            if (lengthForCount(k, candidateSlots.length > k) <= maxLength) return k;
        }
        return 1;
    }

    // Prioritize active, then urgent, then remaining occupied up to effectiveMaxVisible, sorted ascending.
    readonly property var shownSlots: {
        if (effectiveMaxVisible <= 0 || candidateSlots.length === 0) return [];
        if (candidateSlots.length <= effectiveMaxVisible) return candidateSlots;
        const picked = [];
        const has = {};
        const add = (n) => {
            if (!has[n] && picked.length < effectiveMaxVisible) {
                has[n] = true;
                picked.push(n);
            }
        };
        for (let i = 0; i < active.length; i++) add(active[i]);
        for (let i = 0; i < urgent.length; i++) add(urgent[i]);
        for (let i = 0; i < candidateSlots.length; i++) add(candidateSlots[i]);
        picked.sort((a, b) => a - b);
        return picked;
    }

    readonly property int overflowCount: Math.max(0, candidateSlots.length - shownSlots.length)
    readonly property int columns: horizontal ? Math.max(1, shownSlots.length) : vCols
    implicitWidth: horizontal ? Math.ceil(plate.implicitWidth) : 0
    implicitHeight: horizontal ? 0 : Math.ceil(plate.implicitHeight)

    function stateOf(n) {
        if (urgent.includes(n)) return "urgent";
        if (active.includes(n)) return "current";
        return existing.includes(n) ? "occupied" : "empty";
    }
    function act(n) { return (contract.actions ?? []).find(a => a.id === "activate" && a.arg && a.arg.slot === n) ?? null; }

    BText {
        id: moreMeasure
        visible: false
        role: "mono"; size: "code"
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
        compact: root.compact
        tile: root.tile
        fill: "alt"
        stripIndex: root.stripCode ? root.stripCode[0] : ""
        stripTag: root.stripCode ? root.stripCode[1] : ""
        basePattern: Tokens.ok ? Tokens.t.decor.workspacePattern : "none"
        basePatternColor: root.c ? root.c.altFillInk : "transparent"

        Item {
            readonly property real wsPad: root.wsPad
            readonly property real wsGap: root.wsGap
            readonly property bool hasSlots: root.shownSlots.length > 0
            readonly property bool hasMore: root.overflowCount > 0
            implicitWidth: root.horizontal
                ? ((hasSlots ? grid.implicitWidth + (hasMore ? moreText.implicitWidth + wsGap : 0) : stateText.implicitWidth) + wsPad + wsPad)
                : 0
            implicitHeight: root.horizontal
                ? 0
                : ((hasSlots ? grid.implicitHeight + (hasMore ? moreText.implicitHeight + wsGap : 0) : stateText.implicitHeight) + wsPad + wsPad)
            width: root.horizontal ? implicitWidth : parent.width
            height: root.horizontal ? parent.height : implicitHeight

            BText {
                id: stateText
                visible: !parent.hasSlots
                anchors.centerIn: parent
                role: "mono"; size: "code"
                color: root.c ? root.c.altFillInk : "transparent"
                text: Tokens.ok ? (root.contract.state === "error" ? Tokens.t.codes.words.error : root.contract.state === "unavailable" ? Tokens.t.codes.words.unavailable : root.contract.label) : ""
            }
            Grid {
                id: grid
                visible: parent.hasSlots
                anchors {
                    left: parent.left
                    top: parent.top
                    right: root.horizontal ? undefined : parent.right
                    bottom: root.horizontal ? parent.bottom : undefined
                    leftMargin: parent.wsPad
                    rightMargin: root.horizontal ? 0 : parent.wsPad
                    topMargin: parent.wsPad
                    bottomMargin: root.horizontal ? parent.wsPad : 0
                }
                columns: root.columns
                spacing: parent.wsGap
                Repeater {
                    model: root.shownSlots
                    Slot {
                        required property int modelData
                        width: root.horizontal
                            ? (root.sp ? Tokens.pick(root.sp.horizontalSlotWidth, root.compact) : 0)
                            : Math.floor((grid.width - grid.spacing * (root.columns - 1)) / root.columns)
                        height: root.horizontal
                            ? grid.height
                            : (root.sp ? Tokens.pick(root.sp.slotHeight, root.compact) : 0)
                        number: modelData
                        slotState: root.stateOf(modelData)
                        action: root.act(modelData)
                        onActivated: if (action && action.enabled) root.contract.invoke(action.id, action.arg)
                    }
                }
            }
            BText {
                id: moreText
                visible: parent.hasMore
                anchors {
                    right: parent.right
                    rightMargin: parent.wsPad
                    top: root.horizontal ? undefined : grid.bottom
                    topMargin: root.horizontal ? 0 : parent.wsGap
                    verticalCenter: root.horizontal ? parent.verticalCenter : undefined
                }
                role: "mono"; size: "code"
                color: root.c ? root.c.altFillInk : "transparent"
                text: `+${root.overflowCount}`
            }
        }
    }
}
