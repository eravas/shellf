pragma ComponentBehavior: Bound

import QtQuick

// A tile of rows under one header (battery, audio, display, network), or the system tile: CPU,
// memory and disk (only while expanded; its header is the switch), the theme switcher and power. Supports axis-symmetric
// inline gauge expansion (horizontally on top/bottom bars, vertically on left/right bars).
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
    readonly property var spStrip: tk ? tk.space.strip : null
    readonly property real pad: tk ? Tokens.pick(tk.space.barPad, compact) : 0
    readonly property real bw: tk ? tk.border.plate : 0
    readonly property int inset: Math.ceil(bw)
    readonly property real divH: tk ? tk.border.divider : 0
    readonly property real itemLen: sp ? Tokens.pick(horizontal ? sp.horizontalWidth : sp.height, compact) : 0
    readonly property real hGap: horizontal && sp ? (sp.horizontalGap ?? 0) : 0
    readonly property real halfGap: hGap / 2   // token-lint: allow (half of horizontal divider gap)

    readonly property var stripCode: {
        if (!tk || !tk.codes.strip) return null;
        const key = tile && tile.type ? tile.type : (contract ? contract.name : "system");
        return tk.codes.group[key] ?? tk.codes.strip[key] ?? tk.codes.strip.system ?? null;
    }
    readonly property string stripIndex: stripCode ? stripCode[0] : ""
    readonly property string stripTag: stripCode ? stripCode[1] : ""
    // The system tile: its header stays when compact, because it is the switch.
    readonly property bool collapsible: contract !== null && contract.name === "system"
    readonly property bool showStrip: (!compact || collapsible) && stripTag !== ""
    readonly property real stripH: showStrip && !horizontal && spStrip ? spStrip.height : 0
    readonly property real stripW: showStrip && horizontal && spStrip ? spStrip.horizontalWidth : 0
    readonly property real stripLead: showStrip ? ((horizontal ? stripW : stripH) + divH) : 0
    readonly property color stripInk: !c ? "transparent" : mark !== "" ? Tokens.roleInk(mark) : c.ink
    readonly property real innerRadius: Math.max(0, (tk ? tk.radius.plate : 0) - inset)

    readonly property var itemList: {
        if (tile && tile.items && tile.items.length > 0) {
            const out = [];
            for (let i = 0; i < tile.items.length; i++) out.push(tile.items[i]);
            return out;
        }
        return contract ? [contract.name] : [];
    }

    // Track per-item inline expansion extra length along the bar's primary axis.
    property var inlineExtras: ({})
    function setInlineExtra(name, extra) {
        const cur = inlineExtras[name] ?? 0;
        if (Math.abs(cur - extra) < 0.1) return;   // token-lint: allow (sub-pixel threshold)
        const next = Object.assign({}, inlineExtras);
        if (extra <= 0) delete next[name];
        else next[name] = extra;
        inlineExtras = next;
    }

    // Each row's resting length, as the row reports it (itemLen until then).
    property var restLengths: ({})
    function setRestLength(name, len) {
        if (!(len > 0) || restLengths[name] === len) return;
        const next = Object.assign({}, restLengths);
        next[name] = len;
        restLengths = next;
    }

    // ---- the system tile's metrics. `openness` (0–1) is how far they are out: the tile's length
    // follows it and the bar lays out again around it (decor first, then condensing), as for any
    // tile that changes size. With too little room (maxLength) the last ones are left out.
    readonly property var metricNames: ["cpu", "memory", "disk"]
    function isMetric(name) { return metricNames.includes(name); }
    readonly property bool metricsOpen: collapsible && contract.detail.expanded === true
    property real openness: 0
    property bool opened: false
    Component.onCompleted: { openness = metricsOpen ? 1 : 0; opened = true; }
    onMetricsOpenChanged: if (opened) openAnim.go(metricsOpen)
    NumberAnimation {
        id: openAnim
        target: root
        property: "openness"
        function go(open) {
            stop();
            const m = root.tk ? root.tk.motion : null;
            if (!m || (root.bar && root.bar.barState.motion !== "full")) { root.openness = open ? 1 : 0; return; }
            from = root.openness;
            to = open ? 1 : 0;
            duration = open ? m.expandMs : m.collapseMs;
            easing.type = Easing.BezierSpline;   // token-lint: allow (BezierSpline wrapper for token curve)
            easing.bezierCurve = (open ? m.expandCurve : m.collapseCurve).concat([1, 1]);
            start();
        }
    }
    property real maxLength: 0
    property var metricLengths: ({})
    function setMetricLength(name, len) {
        if (!(len > 0) || metricLengths[name] === len) return;
        const next = Object.assign({}, metricLengths);
        next[name] = len;
        metricLengths = next;
    }
    readonly property real dividerLen: divH + halfGap + halfGap
    function metricsLength(names) {
        return names.reduce((sum, n) => sum + Math.round((metricLengths[n] ?? itemLen) * openness) + dividerLen, 0);
    }
    readonly property var metricsThatFit: {
        const all = itemList.filter(isMetric);
        if (maxLength <= 0) return all;
        let n = all.length;
        while (n > 0 && minLength + metricsLength(all.slice(0, n)) > maxLength) n--;
        return all.slice(0, n);
    }
    // Without the metrics: what the bar may shrink the tile to.
    readonly property real minLength: !collapsible ? -1 : Math.ceil(inset + inset + stripLead
        + itemList.filter(n => !isMetric(n) && isRowVisible(n)).reduce((sum, n) => sum + (restLengths[n] ?? itemLen) + dividerLen, 0) - dividerLen)

    function isRowVisible(name) {
        const ct = contracts ? contracts[name] : null;
        if (isMetric(name)) return openness > 0 && metricsThatFit.includes(name);
        if (!ct) return false;
        const d = ct.detail ?? ({});
        return !(ct.state === "absent" && !(name === "battery" && d.profileState === "ready" && (d.profiles ?? []).length > 0));
    }

    // The header shows the strongest state of the rows; the row it comes from is filled as well
    // where the header alone doesn't say which (several rows, or no header).
    function rowMark(name) {
        const ct = isMetric(name) ? contract : isRowVisible(name) ? contracts[name] : null;
        return ct && ct.state !== "unavailable" ? Tokens.markRole(ct) : "";
    }
    readonly property string mark: Tokens.strongest(itemList.map(rowMark))
    readonly property bool marksRows: !showStrip || layoutData.count > 1

    function isExpandable(name) {
        return !["volume", "microphone", "brightness", "theme"].includes(name) && !isMetric(name);
    }

    // Inline growth is laid out in whole pixels, rounded on the running total: the bar shifts the
    // tile by that same total, so rows past a growing one hold still (a fraction here against a
    // whole pixel there made them shake), also while one gauge closes as the next opens.
    readonly property var layoutData: {
        const rows = [];
        const dividers = [];
        let pos = root.inset + root.stripLead;
        let extras = 0;   // exact growth so far
        let grown = 0;    // the whole pixels of it already in pos
        let vis = 0;
        let expVis = -1;
        for (let i = 0; i < itemList.length; i++) {
            const nm = itemList[i];
            if (!isRowVisible(nm)) {
                rows.push({ name: nm, pos, len: 0, visible: false, afterExp: false, visIdx: -1 });
                continue;
            }
            if (vis > 0) {
                pos += root.halfGap;
                dividers.push({ pos, afterExp: expVis >= 0, beforeVis: vis });
                pos += root.divH + root.halfGap;
            }
            if (nm === expandedItem) expVis = vis;
            const afterExp = expVis >= 0 && nm !== expandedItem;
            extras += root.inlineExtras[nm] ?? 0;
            const extra = Math.round(extras) - grown;
            grown += extra;
            const len = root.isMetric(nm) ? Math.round((root.metricLengths[nm] ?? root.itemLen) * root.openness)
                : (root.restLengths[nm] ?? root.itemLen) + extra;
            rows.push({ name: nm, pos, len, visible: true, afterExp, visIdx: vis });
            pos += len;
            vis++;
        }
        return { rows, dividers, expVis, count: vis, length: vis > 0 ? Math.ceil(pos + root.inset) : 0, restLength: vis > 0 ? Math.ceil(pos - grown + root.inset) : 0 };
    }

    readonly property bool hidden: layoutData.count === 0
    readonly property real preferredLength: layoutData.length
    // Without the inline gauge: what the bar lays out; it pushes for the rest (Bar.qml, inlineExtras).
    readonly property real restLength: collapsible ? minLength + (openness > 0 ? metricsLength(itemList.filter(isMetric)) : 0) : layoutData.restLength
    readonly property real inlineExtra: layoutData.length - layoutData.restLength
    implicitWidth: horizontal ? preferredLength : 0
    implicitHeight: horizontal ? 0 : preferredLength
    visible: !hidden

    readonly property bool peeking: false

    function rowRect(itemName) {
        const r = layoutData.rows.find(x => x.name === itemName);
        if (!r) return null;
        return root.horizontal
            ? { x: r.pos, y: plate.y, width: r.len, height: plate.height }
            : { x: plate.x, y: r.pos, width: plate.width, height: r.len };
    }

    function subRegions(tileX, tileY) {
        const out = [];
        if (root.collapsible && showStrip) out.push({
            name: "system", tileId: root.tile ? root.tile.id : "", x: tileX, y: tileY,
            width: root.horizontal ? root.inset + root.stripW : root.width,
            height: root.horizontal ? root.height : root.inset + root.stripH,
            hidden: false, opacity: 1, view: "header", peekWidth: 0,
        });
        for (let i = 0; i < layoutData.rows.length; i++) {
            const row = layoutData.rows[i];
            if (root.isMetric(row.name)) continue;   // nothing to press
            const rpos = row.pos + (row.afterExp ? root.expandDelta : 0);
            const isExp = row.name === root.expandedItem;
            out.push({
                name: row.name,
                tileId: root.tile ? root.tile.id : "",
                x: row.visible ? (root.horizontal ? tileX + rpos : tileX) : tileX,
                y: row.visible ? (root.horizontal ? tileY : tileY + rpos) : tileY,
                width: row.visible ? (root.horizontal ? row.len : root.width) : 0,
                height: row.visible ? (root.horizontal ? root.height : row.len) : 0,
                hidden: !row.visible,
                opacity: isExp ? root.expandedRowOpacity : 1,
                view: root.collapsible ? "TileButton.qml" : "DockRow.qml",
                peekWidth: 0,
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
        fillColor: Tokens.fillColor(root.tile && root.tile.fill ? root.tile.fill : "default", "surface")
        pattern: root.tile && root.tile.pattern !== null && root.tile.pattern !== undefined
            ? root.tile.pattern : (root.tk ? root.tk.decor.dockPattern : "none")
        patternColor: root.tile && root.tile.patternColor
            ? Tokens.fillColor(root.tile.patternColor, "ink") : (root.c ? root.c.ink : "transparent")
        borderWidth: root.bw
        borderColor: fillColor

        Rectangle {
            visible: root.showStrip
            x: root.inset
            y: root.inset
            width: root.horizontal ? root.stripW : Math.max(0, plate.width - root.inset - root.inset)
            height: root.horizontal ? Math.max(0, plate.height - root.inset - root.inset) : root.stripH
            topLeftRadius: root.innerRadius
            topRightRadius: root.horizontal ? 0 : root.innerRadius
            bottomLeftRadius: root.horizontal ? root.innerRadius : 0
            color: !root.c ? "transparent" : root.mark !== "" ? root.c[root.mark] : root.c.recess
            clip: true

            MouseArea {
                anchors.fill: parent
                enabled: root.collapsible
                cursorShape: root.collapsible ? Qt.PointingHandCursor : Qt.ArrowCursor
                onClicked: root.contract.invoke("toggle", {})
            }

            Row {
                visible: !root.horizontal
                anchors {
                    left: parent.left
                    leftMargin: root.spStrip ? root.spStrip.padX : 0
                    verticalCenter: parent.verticalCenter
                }
                spacing: root.spStrip ? root.spStrip.gap : 0
                BText {
                    visible: root.stripIndex !== ""
                    role: "mono"; size: "rail"; weight: "bold"; spacing: "rail"
                    color: !root.c ? "transparent" : root.mark !== "" ? root.stripInk : root.c.accent
                    text: root.stripIndex
                }
                BText {
                    role: "mono"; size: "rail"; weight: "bold"; spacing: "rail"
                    color: root.stripInk
                    text: root.stripTag
                }
            }
            Row {
                visible: !root.horizontal
                anchors {
                    right: parent.right
                    rightMargin: root.spStrip ? root.spStrip.padX : 0
                    verticalCenter: parent.verticalCenter
                }
                spacing: root.spStrip ? root.spStrip.barGap : 0
                Repeater {
                    model: 3   // token-lint: allow (3-bar stencil mark)
                    Rectangle {
                        required property int index
                        width: root.spStrip ? (index === 1 ? root.spStrip.barW : Math.max(1, root.spStrip.barW - 1)) : 0
                        height: root.spStrip ? root.spStrip.barH : 0
                        color: root.stripInk
                    }
                }
            }
            BText {
                visible: root.horizontal
                anchors.centerIn: parent
                rotation: root.tk ? root.tk.space.rail.rotation : 0
                role: "mono"; size: "rail"; weight: "bold"; spacing: "rail"
                color: root.stripInk
                text: root.stripTag
            }
        }

        Rectangle {
            visible: root.showStrip
            x: root.horizontal ? (root.inset + root.stripW) : root.inset
            y: root.horizontal ? root.inset : (root.inset + root.stripH)
            width: root.horizontal ? root.divH : Math.max(0, plate.width - root.inset - root.inset)
            height: root.horizontal ? Math.max(0, plate.height - root.inset - root.inset) : root.divH
            color: root.c ? root.c.line : "transparent"
        }
    }

    Repeater {
        model: root.layoutData.dividers
        Rectangle {
            required property var modelData
            x: root.horizontal ? (modelData.pos + (modelData.afterExp ? root.expandDelta : 0)) : (root.pad + root.bw)
            y: root.horizontal ? (root.pad + root.bw) : (modelData.pos + (modelData.afterExp ? root.expandDelta : 0))
            width: root.horizontal ? root.divH : Math.max(0, root.width - x - x)
            height: root.horizontal ? Math.max(0, root.height - y - y) : root.divH
            color: root.c ? root.c.line : "transparent"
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
            readonly property var rowContract: root.isMetric(itemName) ? root.contract : root.contracts ? (root.contracts[itemName] ?? null) : null
            readonly property real rowLen: rowMeta ? rowMeta.len : root.itemLen
            active: rowContract !== null
            visible: !!(rowMeta && rowMeta.visible)
            x: root.horizontal ? (rowMeta ? rowMeta.pos + (rowMeta.afterExp ? root.expandDelta : 0) : 0) : 0
            y: root.horizontal ? 0 : (rowMeta ? rowMeta.pos + (rowMeta.afterExp ? root.expandDelta : 0) : 0)
            width: root.horizontal ? rowLen : root.width
            height: root.horizontal ? root.height : rowLen
            opacity: itemName === root.expandedItem ? root.expandedRowOpacity : 1

            sourceComponent: root.isMetric(itemName) ? metric : root.collapsible ? button : row
            Component {
                id: metric
                MetricRow {
                    code: root.tk ? root.tk.codes.metric[rowLoader.itemName] : ""
                    percent: root.contract.detail[rowLoader.itemName]
                    edge: root.edge
                    compact: root.compact
                    width: root.horizontal ? rowLoader.rowLen : root.width
                    height: root.horizontal ? root.height : rowLoader.rowLen
                    onFullLengthChanged: Qt.callLater(() => root.setMetricLength(rowLoader.itemName, fullLength))
                    Component.onCompleted: root.setMetricLength(rowLoader.itemName, fullLength)
                }
            }
            Component {
                id: button
                TileButton {
                    contract: rowLoader.rowContract
                    bar: root.bar
                    tileId: root.tile ? root.tile.id : ""
                    edge: root.edge
                    compact: root.compact
                    mark: root.marksRows ? root.rowMark(rowLoader.itemName) : ""
                    width: root.horizontal ? rowLoader.rowLen : root.width
                    height: root.horizontal ? root.height : rowLoader.rowLen
                    onFullLengthChanged: Qt.callLater(() => root.setRestLength(rowLoader.itemName, fullLength))
                    Component.onCompleted: root.setRestLength(rowLoader.itemName, fullLength)
                }
            }
            Component {
              id: row
              DockRow {
                contract: rowLoader.rowContract
                tileId: root.tile ? root.tile.id : ""
                parentFillColor: plate.fillColor
                bar: root.bar
                systemTile: root
                compact: root.compact
                edge: root.edge
                expanded: root.expanded && root.expandedItem === rowLoader.itemName
                width: root.horizontal ? rowLoader.rowLen : root.width
                height: root.horizontal ? root.height : rowLoader.rowLen
              }
            }
        }
    }
}
