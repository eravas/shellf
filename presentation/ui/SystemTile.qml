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
    readonly property real rowH: sp ? Tokens.pick(sp.height, compact) : 0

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
        let y = root.inset;
        let vis = 0;
        let expVis = -1;
        for (let i = 0; i < itemList.length; i++) {
            const nm = itemList[i];
            if (!isRowVisible(nm)) {
                rows.push({ name: nm, y, visible: false, afterExp: false, visIdx: -1 });
                continue;
            }
            if (vis > 0) dividers.push({ y, afterExp: expVis >= 0, beforeVis: vis });
            y = vis > 0 ? y + root.divH : y;
            if (nm === expandedItem) expVis = vis;
            const afterExp = expVis >= 0 && nm !== expandedItem;
            rows.push({ name: nm, y, visible: true, afterExp, visIdx: vis });
            y += root.rowH;
            vis++;
        }
        return { rows, dividers, expVis, count: vis, height: vis > 0 ? Math.ceil(y + root.inset) : 0 };
    }

    readonly property bool hidden: layoutData.count === 0
    readonly property real preferredLength: layoutData.height
    implicitHeight: preferredLength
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
        return r ? { x: plate.x, y: r.y, width: plate.width, height: root.rowH } : null;
    }

    function subRegions(tileX, tileY) {
        const out = [];
        for (let i = 0; i < layoutData.rows.length; i++) {
            const row = layoutData.rows[i];
            const it = rowRep.itemAt(i);
            const ry = tileY + row.y + (row.afterExp ? root.expandDelta : 0);
            const isExp = row.name === root.expandedItem;
            out.push({
                name: row.name,
                tileId: root.tile ? root.tile.id : "",
                x: tileX,
                y: row.visible ? ry : tileY,
                width: root.width,
                height: row.visible ? root.rowH : 0,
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
        x: root.pad
        y: 0
        width: Math.max(0, root.width - root.pad - root.pad)
        height: root.height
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
            x: root.pad + root.bw
            width: Math.max(0, root.width - x - x)
            y: modelData.y + (modelData.afterExp ? root.expandDelta : 0)
            height: root.divH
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
            x: 0
            y: rowMeta ? rowMeta.y + (rowMeta.afterExp ? root.expandDelta : 0) : 0
            width: root.width
            height: root.rowH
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
                width: root.width
                height: root.rowH
            }
        }
    }
}
