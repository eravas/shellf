pragma ComponentBehavior: Bound

import QtQuick

// Grouped or single-item system tile: renders a plate behind configurable DockRow items
// with crisp horizontal dividers. Does not clip children so compact level peeks extend out.
Item {
    id: root
    property var contract: null
    property var contracts: ({})
    property var tile: null
    property var bar: null
    property bool compact: false
    property string edge: "left"
    readonly property bool horizontal: edge === "top" || edge === "bottom"
    property bool expanded: false
    property string expandedItem: ""
    property real expandDelta: 0
    property real expandedRowOpacity: 1

    readonly property var tk: Tokens.ok ? Tokens.t : null
    readonly property var c: tk ? tk.color : null
    readonly property var sp: tk ? tk.space.row : null
    readonly property real pad: tk ? Tokens.pick(tk.space.barPad, compact) : 0
    readonly property real bw: tk ? tk.border.plate : 0
    readonly property int inset: Math.ceil(bw)
    readonly property real divH: tk ? tk.border.divider : 0
    readonly property real itemLen: sp ? Tokens.pick(horizontal ? sp.horizontalWidth : sp.height, compact) : 0

    readonly property var itemList: {
        if (tile && tile.items && tile.items.length > 0) {
            const out = [];
            for (let i = 0; i < tile.items.length; i++) out.push(tile.items[i]);
            return out;
        }
        return contract ? [contract.name] : [];
    }

    function isRowVisible(name) {
        const ct = contracts ? contracts[name] : null;
        if (!ct) return false;
        const d = ct.detail ?? ({});
        return !(ct.state === "absent" && !(name === "battery" && d.profileState === "ready" && (d.profiles ?? []).length > 0));
    }

    function isExpandable(name) {
        return name !== "volume" && name !== "microphone" && name !== "brightness";
    }

    readonly property var layoutData: {
        const rows = [];
        const dividers = [];
        let pos = root.inset;
        let vis = 0;
        let expVis = -1;
        for (let i = 0; i < itemList.length; i++) {
            const nm = itemList[i];
            if (!isRowVisible(nm)) {
                rows.push({ name: nm, pos, visible: false, afterExp: false, visIdx: -1 });
                continue;
            }
            if (vis > 0) dividers.push({ pos, afterExp: expVis >= 0, beforeVis: vis });
            pos = vis > 0 ? pos + root.divH : pos;
            if (nm === expandedItem) expVis = vis;
            const afterExp = expVis >= 0 && nm !== expandedItem;
            rows.push({ name: nm, pos, visible: true, afterExp, visIdx: vis });
            pos += root.itemLen;
            vis++;
        }
        return { rows, dividers, expVis, count: vis, length: vis > 0 ? Math.ceil(pos + root.inset) : 0 };
    }

    readonly property bool hidden: layoutData.count === 0
    readonly property real preferredLength: layoutData.length
    implicitWidth: horizontal ? preferredLength : width
    implicitHeight: horizontal ? height : preferredLength
    visible: !hidden

    readonly property bool peeking: {
        for (let i = 0; i < rowRep.count; i++) {
            const it = rowRep.itemAt(i);
            if (it && it.peeking) return true;
        }
        return false;
    }

    function rowRect(itemName) {
        const r = layoutData.rows.find(x => x.name === itemName);
        if (!r) return null;
        return root.horizontal
            ? { x: r.pos, y: plate.y, width: root.itemLen, height: plate.height }
            : { x: plate.x, y: r.pos, width: plate.width, height: root.itemLen };
    }

    function subRegions(tileX, tileY) {
        const out = [];
        for (let i = 0; i < layoutData.rows.length; i++) {
            const row = layoutData.rows[i];
            const it = rowRep.itemAt(i);
            const rpos = row.pos + (row.afterExp ? root.expandDelta : 0);
            const isExp = row.name === root.expandedItem;
            out.push({
                name: row.name,
                tileId: root.tile ? root.tile.id : "",
                x: row.visible ? (root.horizontal ? tileX + rpos : tileX) : tileX,
                y: row.visible ? (root.horizontal ? tileY : tileY + rpos) : tileY,
                width: row.visible ? (root.horizontal ? root.itemLen : root.width) : 0,
                height: row.visible ? (root.horizontal ? root.height : root.itemLen) : 0,
                hidden: !row.visible,
                opacity: isExp ? root.expandedRowOpacity : 1,
                view: "DockRow.qml",
                peekWidth: it && typeof it.peekWidth === "number" ? it.peekWidth : 0,
            });
        }
        return out;
    }

    SurfaceFill {
        id: plate
        x: root.horizontal ? 0 : root.pad
        y: root.horizontal ? root.pad : 0
        width: root.horizontal ? root.width : Math.max(0, root.width - root.pad - root.pad)
        height: root.horizontal ? Math.max(0, root.height - root.pad - root.pad) : root.height
        radius: root.tk ? root.tk.radius.plate : 0
        fillColor: Tokens.fillColor(root.tile && root.tile.fill ? root.tile.fill : "invertedFill", "invertedFill")
        pattern: root.tile && root.tile.pattern !== null && root.tile.pattern !== undefined
            ? root.tile.pattern : (root.tk ? root.tk.decor.dockPattern : "none")
        patternColor: root.tile && root.tile.patternColor
            ? Tokens.fillColor(root.tile.patternColor, "invertedInk") : (root.c ? root.c.invertedInk : "transparent")
        borderWidth: root.bw
        borderColor: fillColor
    }

    Repeater {
        model: root.layoutData.dividers
        Rectangle {
            required property var modelData
            x: root.horizontal ? (modelData.pos + (modelData.afterExp ? root.expandDelta : 0)) : (root.pad + root.bw)
            y: root.horizontal ? (root.pad + root.bw) : (modelData.pos + (modelData.afterExp ? root.expandDelta : 0))
            width: root.horizontal ? root.divH : Math.max(0, root.width - x - x)
            height: root.horizontal ? Math.max(0, root.height - y - y) : root.divH
            color: root.c ? root.c.invertedDivider : "transparent"
        }
    }

    Repeater {
        id: rowRep
        model: root.itemList.length
        Loader {
            id: rowLoader
            required property int index
            readonly property string itemName: root.itemList[index]
            readonly property var rowMeta: root.layoutData.rows[index]
            readonly property var rowContract: root.contracts ? (root.contracts[itemName] ?? null) : null
            readonly property real peekWidth: item && typeof item.peekWidth === "number" ? item.peekWidth : 0
            readonly property bool peeking: !!(item && item.peeking === true)
            active: rowContract !== null
            visible: !!(rowMeta && rowMeta.visible)
            x: root.horizontal ? (rowMeta ? rowMeta.pos + (rowMeta.afterExp ? root.expandDelta : 0) : 0) : 0
            y: root.horizontal ? 0 : (rowMeta ? rowMeta.pos + (rowMeta.afterExp ? root.expandDelta : 0) : 0)
            width: root.horizontal ? root.itemLen : root.width
            height: root.horizontal ? root.height : root.itemLen
            opacity: itemName === root.expandedItem ? root.expandedRowOpacity : 1
            z: peeking ? 1 : 0

            sourceComponent: DockRow {
                contract: rowLoader.rowContract
                tileId: root.tile ? root.tile.id : ""
                parentFillColor: plate.fillColor
                bar: root.bar
                compact: root.compact
                edge: root.edge
                expanded: root.expanded && root.expandedItem === rowLoader.itemName
                width: root.horizontal ? root.itemLen : root.width
                height: root.horizontal ? root.height : root.itemLen
            }
        }
    }
}
