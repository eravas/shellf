pragma ComponentBehavior: Bound

import QtQuick

// Running toplevel windows: compact icon grid. Left click activates/unminimizes; middle click closes.
// Shrinks down to a minimum of 1 window + "+N" when the bar runs out of room after decor tiles collapse.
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
    readonly property var host: root.bar
    readonly property var items: contract.detail.items ?? []
    readonly property bool failed: contract.state === "error" || contract.state === "unavailable"
    readonly property bool hidden: !failed && items.length === 0
    visible: !hidden

    readonly property var c: Tokens.ok ? Tokens.t.color : null
    readonly property var sp: Tokens.ok ? Tokens.t.space.taskbar : null
    readonly property var stripCode: Tokens.ok && Tokens.t.codes.strip ? (Tokens.t.codes.strip.windows ?? null) : null
    readonly property real pad: Tokens.ok ? Tokens.pick(Tokens.t.space.barPad, compact) : 0
    readonly property real tbPad: sp ? sp.pad : 0
    readonly property real tbGap: sp ? sp.gap : 0
    readonly property int cellSize: sp ? Tokens.pick(horizontal ? sp.horizontalCell : sp.cell, compact) : 0
    readonly property int iconSize: sp ? Tokens.pick(sp.icon, compact) : 0
    readonly property int vCols: sp ? Math.max(1, Tokens.pick(sp.columns, compact)) : 1
    readonly property int maxPreview: sp ? Math.min(items.length, Tokens.pick(sp.preview, compact)) : items.length
    readonly property real chromeLen: plate.inset + plate.inset
        + (plate.showStrip ? (horizontal ? plate.stripW : plate.stripH) + plate.divSize : 0)
        + tbPad + tbPad
    readonly property real moreSize: horizontal ? (moreMeasure.implicitWidth + tbGap) : (moreMeasure.implicitHeight + tbGap)

    function lengthForCount(n, hasOverflow) {
        if (n <= 0) return Math.ceil(chromeLen);
        const units = horizontal ? n : Math.ceil(n / vCols);
        const body = units * cellSize + Math.max(0, units - 1) * tbGap + (hasOverflow ? moreSize : 0);
        return Math.ceil(chromeLen + body);
    }

    readonly property real preferredLength: lengthForCount(maxPreview, items.length > maxPreview)
    readonly property real minLength: items.length > 0 ? lengthForCount(1, items.length > 1) : preferredLength

    readonly property int previewCount: {
        if (maxPreview <= 1 || maxLength <= 0) return maxPreview;
        for (let k = maxPreview; k >= 1; k--) {
            if (lengthForCount(k, items.length > k) <= maxLength) return k;
        }
        return 1;
    }

    readonly property var previewItems: {
        if (previewCount <= 0 || items.length === 0) return [];
        if (items.length <= previewCount) return items;
        const pickedIdx = [];
        const has = {};
        const addIdx = (i) => {
            if (!has[i] && pickedIdx.length < previewCount) {
                has[i] = true;
                pickedIdx.push(i);
            }
        };
        for (let i = 0; i < items.length; i++) if (items[i].activated === true) addIdx(i);
        for (let i = 0; i < items.length; i++) addIdx(i);
        pickedIdx.sort((a, b) => a - b);
        return pickedIdx.map(i => items[i]);
    }
    readonly property int more: items.length - previewItems.length
    implicitWidth: horizontal ? Math.ceil(plate.implicitWidth) : 0
    implicitHeight: horizontal ? 0 : Math.ceil(plate.implicitHeight)

    BText {
        id: moreMeasure
        visible: false
        role: "mono"; size: "code"; weight: "bold"
        text: "+9"   // token-lint: allow (stable +N measurement width)
    }

    Press { host: root.host; contract: root.contract; tileId: root.tile ? root.tile.id : "" }
    Plate {
        id: plate
        x: root.horizontal ? 0 : root.pad
        y: root.horizontal ? root.pad : 0
        width: root.horizontal ? implicitWidth : Math.max(0, parent.width - root.pad - root.pad)
        height: root.horizontal ? Math.max(0, parent.height - root.pad - root.pad) : implicitHeight
        horizontal: root.horizontal
        compact: root.compact
        tile: root.tile
        stripIndex: root.stripCode ? root.stripCode[0] : ""
        stripTag: root.stripCode ? root.stripCode[1] : ""
        Item {
            implicitWidth: root.horizontal ? Math.ceil(layoutBox.implicitWidth + root.tbPad + root.tbPad) : 0
            implicitHeight: root.horizontal ? 0 : Math.ceil(layoutBox.implicitHeight + root.tbPad + root.tbPad)
            width: root.horizontal ? implicitWidth : parent.width
            height: root.horizontal ? parent.height : implicitHeight
            Grid {
                id: layoutBox
                anchors.centerIn: parent
                columns: root.horizontal ? 2 : 1   // token-lint: allow (icons then count)
                spacing: root.tbGap
                horizontalItemAlignment: Grid.AlignHCenter
                verticalItemAlignment: Grid.AlignVCenter
                Grid {
                    id: grid
                    columns: root.horizontal ? Math.max(1, root.previewItems.length) : root.vCols
                    spacing: root.tbGap
                    Repeater {
                        model: root.previewItems
                        SurfaceFill {
                            id: cell
                            required property var modelData
                            readonly property string hitRole: `window:${modelData.key}`
                            width: root.cellSize
                            height: root.cellSize
                            radius: Tokens.ok ? Tokens.t.radius.small : 0
                            borderWidth: !Tokens.ok ? 0 : modelData.activated ? Tokens.t.border.slot : Tokens.t.border.row
                            borderColor: !root.c ? "transparent" : modelData.activated ? root.c.accent : fillColor
                            fillColor: !root.c ? "transparent" : modelData.activated ? root.c.well : area.containsMouse ? Tokens.alpha(root.c.ink, "hover") : root.c.recess
                            opacity: modelData.minimized ? (root.sp ? root.sp.dimOpacity : 1) : 1

                            Image {
                                id: iconImg
                                anchors.centerIn: parent
                                width: root.iconSize
                                height: root.iconSize
                                sourceSize: Qt.size(width, height)
                                source: cell.modelData.icon ?? ""
                                visible: source !== "" && status === Image.Ready
                                fillMode: Image.PreserveAspectFit
                                asynchronous: true
                            }
                            BText {
                                visible: !iconImg.visible
                                anchors.centerIn: parent
                                role: "mono"; size: "code"; weight: "bold"
                                color: !root.c ? "transparent" : cell.modelData.activated ? root.c.accent : root.c.ink
                                text: (cell.modelData.appId || cell.modelData.title || "?").slice(0, 2).toUpperCase()   // token-lint: allow (2-letter app monogram)
                            }
                            MouseArea {
                                id: area
                                anchors.fill: parent
                                hoverEnabled: true
                                acceptedButtons: Qt.LeftButton | Qt.MiddleButton | Qt.RightButton
                                onClicked: (m) => {
                                    if (m.button === Qt.MiddleButton) root.contract.invoke("close", { key: cell.modelData.key });
                                    else if (m.button === Qt.LeftButton) root.contract.invoke("activate", { key: cell.modelData.key });
                                    else if (m.button === Qt.RightButton && root.host) root.host.togglePopover("taskbar", root.tile ? root.tile.id : "");
                                }
                            }
                        }
                    }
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
