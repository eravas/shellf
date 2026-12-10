pragma ComponentBehavior: Bound

import QtQuick
import "common"
import "ui"
import Quickshell
import Quickshell.Wayland
import "common/popover.mjs" as P
import "common/regions.mjs" as R

// One bar on one screen: hosts config-driven presentation/ui tiles and in-bar expansion.
// Reads Contract objects and tile descriptors only.
PanelWindow {
    FrameProbe { name: "bar" }
    id: bar
    required property string edge      // "left" | "right" | "top" | "bottom"
    readonly property bool horizontal: edge === "top" || edge === "bottom"
    required property var barState     // shell.qml: thickness, compact, horizontal, ground, motionTokens, expansionWidth, motion, tiles
    required property var contracts    // Contract objects this bar may show
    required property var transitions  // common/Transitions.qml

    readonly property int thickness: barState.thickness
    readonly property var byName: {
        const m = {};
        for (const c of contracts) m[c.name] = c;
        return m;
    }

    anchors {
        left: bar.edge !== "right"
        right: bar.edge !== "left"
        top: bar.edge !== "bottom"
        bottom: bar.edge !== "top"
    }
    implicitWidth: wideWidth
    implicitHeight: wideHeight
    exclusiveZone: Math.max(0, thickness - padding)
    readonly property bool maskOpen: bar.barFocused || (exp.phase !== "idle" && exp.phase !== "closing")
    property var peekWidths: ({})
    readonly property real peekThickness: {
        let m = 0;
        for (const k of Object.keys(peekWidths)) {
            if (peekWidths[k] > m) m = peekWidths[k];
        }
        return m;
    }
    function setPeek(name, w) {
        const cur = peekWidths[name] ?? 0;
        if (cur === w) return;
        const m = Object.assign({}, peekWidths);
        if (w > 0) m[name] = w;
        else delete m[name];
        peekWidths = m;
    }
    readonly property real stripMaskWidth: Math.max(thickness, peekThickness)
    mask: Region {
        x: !bar.maskOpen && !bar.horizontal ? (bar.edge === "left" ? 0 : bar.width - bar.stripMaskWidth) : 0
        y: !bar.maskOpen && bar.horizontal ? (bar.edge === "top" ? 0 : bar.height - bar.stripMaskWidth) : 0
        width: !bar.maskOpen && !bar.horizontal ? bar.stripMaskWidth : bar.width
        height: !bar.maskOpen && bar.horizontal ? bar.stripMaskWidth : bar.height
    }

    readonly property color groundColor: barState.ground

    surfaceFormat.opaque: false
    color: "transparent"
    Rectangle {
        x: bar.horizontal ? 0 : (bar.edge === "left" ? 0 : bar.width - bar.thickness)
        y: bar.horizontal ? (bar.edge === "top" ? 0 : bar.height - bar.thickness) : 0
        width: bar.horizontal ? bar.width : bar.thickness
        height: bar.horizontal ? bar.thickness : bar.height
        color: bar.groundColor
    }

    WlrLayershell.namespace: "shellf"
    WlrLayershell.layer: WlrLayer.Top
    WlrLayershell.keyboardFocus: (bar.barFocused || exp.phase === "opening" || exp.phase === "open") ? WlrKeyboardFocus.Exclusive : WlrKeyboardFocus.None

    readonly property var tiles: barState.tiles
    readonly property real padding: Tokens.ok ? Tokens.pick(Tokens.t.space.barPad, barState.compact) : 4
    readonly property real gap: padding
    onTilesChanged: {
        reported = {};
        inlineExtras = {};
        if (exp.name !== "") closePopover();
    }
    onHorizontalChanged: {
        if (exp.name !== "") closePopover();
    }

    property var reported: ({})
    function report(tileId, hidden, length, minLength) {
        const mn = typeof minLength === "number" && minLength >= 0 ? Math.min(minLength, length) : length;
        const o = reported[tileId];
        if (o && o.hidden === hidden && o.length === length && o.minLength === mn) return;
        const m = Object.assign({}, reported);
        m[tileId] = { hidden, length, minLength: mn };
        reported = m;
    }
    // Transient growth (a level row's inline gauge) per tile: pushed through expandTiles, as an
    // opened tile is, so it takes decor, then moves neighbours, and never condenses them.
    property var inlineExtras: ({})
    property string inlineRow: ""   // "tileId/name" of the level row whose gauge opened last
    // A level changed by key: its gauge opens as under the pointer. Not behind an open panel.
    function showLevel(name) {
        if (exp.name !== "") return false;
        const s = regionFor(name, "");
        return !!(s && s.isSystem && s.item && s.item.showLevel(name));
    }
    function reportInline(tileId, extra) {
        if ((inlineExtras[tileId] ?? 0) === extra) return;
        const m = Object.assign({}, inlineExtras);
        if (extra > 0) m[tileId] = extra;
        else delete m[tileId];
        inlineExtras = m;
    }
    readonly property var defaultRects: {
        const o = { length: horizontal ? width : height, thickness, padding, gap, horizontal, condenseOrder: barState.condenseOrder };
        let rects = R.layoutTiles(tiles, reported, o);
        for (const id of Object.keys(inlineExtras)) {
            const r = rects[id];
            if (!r || r.hidden) continue;
            const len = horizontal ? r.width : r.height;
            const to = len + inlineExtras[id];
            rects = R.expandTiles(tiles, rects, id, horizontal ? { width: to, subX: 0, subWidth: len } : { height: to, subY: 0, subHeight: len }, o).rects;
        }
        return rects;
    }
    readonly property bool barSettled: screen !== null && (horizontal ? width >= screen.width && screen.width > thickness : height >= screen.height && screen.height > thickness)
    property bool introReady: !barState || barState.motion === "off"
    Timer {
        id: introSettle
        interval: 40
        repeat: false
        onTriggered: bar.introReady = true
    }
    onBarSettledChanged: if (barSettled && !introReady) introSettle.restart()
    Component.onCompleted: if (barSettled && !introReady) introSettle.restart()
    readonly property bool needsCompact: barSettled && barState && !barState.compact
        && R.barNeedsCompact(tiles, reported, { length: horizontal ? width : height, thickness, padding, gap, horizontal })
    // Deferred: needsCompact itself reads barState.compact, so setting it here would be a binding loop.
    onNeedsCompactChanged: if (needsCompact) Qt.callLater(() => { if (bar.needsCompact) bar.barState.compact = true; })

    function baseRect(tileId) {
        return defaultRects[tileId] ?? {
            id: tileId, x: 0, y: 0,
            width: horizontal ? 0 : thickness,
            height: horizontal ? thickness : 0,
            alloc: 0, padGap: 0, decor: false, hidden: true,
        };
    }
    function rectFor(tileId) {
        const b = baseRect(tileId);
        if (!expansion || exp.progress <= 0) return b;
        return R.lerpRect(b, expansion.rects[tileId] ?? b, exp.progress);
    }
    function edgeX(r) { return R.onEdge(r, edge, width, height).x; }
    function edgeY(r) { return R.onEdge(r, edge, width, height).y; }

    Popover {
        id: barPopover
        host: bar
    }

    property string popoverName: ""
    property string expTileId: ""
    property var popoverAnchor: null
    readonly property var popoverContract: byName[popoverName] ?? null

    readonly property int wideWidth: screen ? screen.width : thickness
    readonly property int wideHeight: screen ? screen.height : thickness
    readonly property alias wide: exp.wide
    readonly property alias expNotice: exp.notice
    readonly property alias expName: exp.name
    readonly property alias expRow: exp.row
    readonly property alias expProgress: exp.progress
    readonly property var expContract: byName[exp.name] ?? null
    readonly property var expLook: exp.name === "" ? null : barPopover
    readonly property real expEdgeMargin: expFrom ? (horizontal ? expFrom.y : expFrom.x) : 0
    readonly property real maxExpWidth: horizontal
        ? Math.max(thickness, wideWidth - 2 * padding)
        : Math.max(thickness, wideWidth - expEdgeMargin - Math.max(padding, expEdgeMargin))
    readonly property real maxExpHeight: Math.max(thickness, wideHeight - expEdgeMargin - Math.max(padding, expEdgeMargin))
    // The clock's panel is the Codex: a size of its own, in space.codex.
    property string codexChapter: "almanac"
    readonly property bool expCodex: exp.name === "clock"
    readonly property var codexSize: {
        const cx = Tokens.ok ? Tokens.t.space.codex : null;
        return cx ? { width: Math.max(cx.width, Math.round(wideWidth * cx.share)), height: Math.max(cx.height, Math.round(wideHeight * cx.share)) } : { width: 0, height: 0 };
    }
    // Opens the Codex on a chapter; another expanded tile folds back first.
    property bool codexNext: false
    function openCodex(chapter) {
        if (chapter) codexChapter = chapter;
        if (exp.name !== "" && exp.name !== "clock") { codexNext = true; closePopover(); }
        else openPopover("clock", "", true);
    }
    readonly property real expWidth: {
        if (expCodex) return Math.min(codexSize.width, maxExpWidth);
        // Never narrower than the tile it takes the place of (SYS with its metrics out).
        const own = horizontal && expTileId !== "" ? baseRect(expTileId).width : 0;
        const base = Math.min(Math.max(barState.expansionWidth, own), maxExpWidth);
        if (!expLook || !expContract || typeof expLook.panelWidth !== "function") return base;
        const w = expLook.panelWidth(expContract, maxExpWidth);
        return typeof w === "number" && Number.isFinite(w) && w > 0
            ? Math.max(thickness, Math.min(Math.max(Math.round(w), own), maxExpWidth))
            : base;
    }
    readonly property real expHeight: expCodex ? codexSize.height : expandedPanel.coreImplicitHeight
    readonly property bool expOverlay: {
        if (exp.name === "") return false;
        const s = regionFor(exp.name, expTileId);
        return !!(s && s.item && s.item["expandedOverlay"] === true);
    }

    ExpansionState {
        id: exp
        wideWidth: bar.wideWidth
        barWidth: bar.width
        targetWidth: bar.expWidth
        motionMode: bar.barState.motion
        motionTokens: bar.barState.motionTokens
        expansionWidth: bar.barState.expansionWidth
        overlay: bar.expOverlay
        onPhaseChanged: {
            if (phase !== "idle" || bar.popoverName !== "") return;
            bar.expTileId = "";
            if (bar.codexNext) { bar.codexNext = false; Qt.callLater(() => bar.openPopover("clock", "", true)); }
        }
        onWidenTimedOut: (failedName) => {
            bar.popoverName = "";
            bar.expTileId = "";
            bar.transitions.popoverClose(failedName);
        }
    }

    readonly property var expFrom: {
        if (expCodex && expTileId === "")   // SUPER+, works without a clock on the bar: out of the edge
            return { x: padding, y: padding, width: horizontal ? codexSize.width : 0, height: horizontal ? 0 : codexSize.height };
        if (exp.name === "" || expTileId === "") return null;
        const b = baseRect(expTileId);
        const s = regionFor(exp.name, expTileId);
        const f = s && s.item ? s.item["expandFrom"] : undefined;
        if (!f || !(f.width > 0) || !(f.height > 0)) return b;
        const fx = edge === "right" ? b.width - f.x - f.width : f.x;
        const fy = edge === "bottom" ? b.height - f.y - f.height : f.y;
        return { x: b.x + fx, y: b.y + fy, width: f.width, height: f.height };
    }
    readonly property var expansion: exp.name === "" || (expTileId === "" && !expCodex) ? null : R.expandTiles(
        tiles, defaultRects, expTileId,
        ({
            x: horizontal ? undefined : expEdgeMargin,
            y: horizontal ? expEdgeMargin : undefined,
            width: expWidth,
            height: horizontal ? Math.min(maxExpHeight, Math.max(thickness, expHeight)) : expHeight,
        }),
        { length: horizontal ? width : height, padding, gap, horizontal }
    )
    readonly property var panelRect: expFrom && expansion && expansion.panel ? R.lerpRect(expFrom, expansion.panel, exp.progress) : { x: 0, y: 0, width: 0, height: 0 }

    signal popoverOpening()
    // The clock opens the Codex at its first chapter, or where it was left (`resume`: the IPC, openCodex).
    function openPopover(name, tileId, resume) {
        const c = byName[name];
        if (!c) return false;
        if (name === "clock" && !resume) codexChapter = "almanac";
        if (name === "volume" || name === "microphone" || name === "brightness" || name === "theme" || name === "system") return false;
        const s = regionFor(name, tileId ?? "");
        if (s && s.item) {
            if (typeof s.item.isExpandable === "function" && s.item.isExpandable(name) === false) return false;
            if (!s.isSystem && s.item.expandable === false) return false;
        }
        popoverOpening();
        const prev = popoverContract;
        if (prev && prev !== c) {
            for (const d of (prev.actions ?? []).filter(a => a.role === "dismiss" && a.enabled)) prev.invoke(d.id, d.arg);
        }
        const a = s && s.item
            ? (s.item.popoverAnchor ? s.item.popoverAnchor : null)
            : null;
        const p = s ? (a ? s.item.mapToItem(null, a.x, a.y) : s.mapToItem(null, 0, 0)) : null;
        const stripX = edge === "right" ? width - thickness : 0;
        const stripY = edge === "bottom" ? height - thickness : 0;
        popoverAnchor = P.anchorRect(edge, screen ? screen.width : 0, thickness,
            s ? { x: p.x - stripX, y: p.y - stripY, width: a ? a.width : s.width, height: a ? a.height : s.height, visible: s.visible } : null,
            padding, screen ? screen.height : 0);
        expTileId = s ? s.tileId : "";
        popoverName = name;
        exp.expandIn(name);
        transitions.popoverOpen(name, popoverAnchor);
        for (const x of (c.actions ?? []).filter(x => x.role === "open" && x.enabled)) c.invoke(x.id, x.arg);
        return true;
    }
    function togglePopover(name, tileId) {
        if (popoverName === name && (!tileId || expTileId === tileId)) closePopover();
        else openPopover(name, tileId ?? "");
    }
    property bool barFocused: false
    property int barFocusIndex: 0
    readonly property var focusItems: {
        void defaultRects;
        void reported;
        void tiles;
        return regionInfo().filter(r => !r.hidden && r.width > 0 && r.height > 0);
    }
    readonly property var focusedItem: barFocused && focusItems.length > 0
        ? focusItems[Math.max(0, Math.min(barFocusIndex, focusItems.length - 1))]
        : null

    function enterBarFocus() {
        barFocused = true;
        if (focusItems.length > 0) barFocusIndex = Math.max(0, Math.min(barFocusIndex, focusItems.length - 1));
        else barFocusIndex = 0;
        barKeyScope.forceActiveFocus();
    }
    function exitBarFocus() {
        barFocused = false;
        if (popoverName !== "") closePopover();
    }
    function toggleBarFocus() {
        if (barFocused || popoverName !== "") {
            exitBarFocus();
            return false;
        }
        enterBarFocus();
        return true;
    }
    function stepBarFocus(delta) {
        const n = focusItems.length;
        if (n <= 0) return;
        barFocusIndex = (barFocusIndex + delta + n) % n;
    }
    function activateFocusedItem(secondary) {
        const it = focusedItem;
        if (!it) return;
        const c = byName[it.name];
        if (!c) return;
        if (it.name === "theme" || it.name === "system") {
            c.invoke("toggle", {});
            return;
        }
        if (it.name === "volume" || it.name === "microphone") {
            const act = secondary
                ? (c.actions ?? []).find(x => x.id === "openMixer" && x.enabled)
                : (c.actions ?? []).find(x => x.role === "primary" && x.enabled);
            if (act) {
                c.invoke(act.id, act.arg ?? {});
                if (secondary) exitBarFocus();
            }
            return;
        }
        if (it.name === "brightness") return;
        if (it.name === "layout" && !secondary) {
            const a = (c.actions ?? []).find(x => x.role === "primary" && x.enabled);
            if (a) { c.invoke(a.id, a.arg ?? {}); return; }
        }
        openPopover(it.name, it.tileId);
    }
    function stepFocusedLevel(role) {
        const it = focusedItem;
        if (!it || (it.name !== "volume" && it.name !== "microphone" && it.name !== "brightness")) return false;
        const c = byName[it.name];
        if (!c) return false;
        const a = (c.actions ?? []).find(x => x.role === role && x.enabled);
        if (!a) return false;
        return c.invoke(a.id, a.arg ?? {});
    }

    function closePopover() {
        const c = popoverContract;
        const was = popoverName;
        popoverName = "";
        exp.collapse();
        if (was !== "") transitions.popoverClose(was);
        for (const d of c ? (c.actions ?? []).filter(a => a.role === "dismiss" && a.enabled) : []) c.invoke(d.id, d.arg);
        if (barFocused) Qt.callLater(() => { if (bar.barFocused && bar.popoverName === "") barKeyScope.forceActiveFocus(); });
    }

    // Introspection helpers for IPC dump
    function codexInfo() { return { open: popoverName === "clock", chapter: codexChapter, star: expandedPanel.codexStar }; }
    function popoverInfo() {
        if (exp.name !== "") return expandedPanel.info();
        return { widthLog: exp.widthLog };
    }
    function slotByTileId(tileId) {
        for (let i = 0; i < regionRepeater.count; i++) {
            const r = regionRepeater.itemAt(i);
            if (r && r.tileId === tileId) return r;
        }
        return null;
    }
    function regionFor(name, tileId) {
        if (tileId && tileId !== "") return slotByTileId(tileId);
        for (let i = 0; i < regionRepeater.count; i++) {
            const r = regionRepeater.itemAt(i);
            if (!r) continue;
            if (r.tile.contract === name) return r;
            if (r.tile.items) {
                for (let j = 0; j < r.tile.items.length; j++) {
                    if (r.tile.items[j] === name) return r;
                }
            }
        }
        return null;
    }
    // The tiles as they rest, whatever is open now (the Codex's Binding page).
    function restingTiles() {
        return tileInfo().map(t => {
            const b = baseRect(t.id), r = R.onEdge(b, edge, width, height);
            return Object.assign({}, t, { x: r.x, y: r.y, width: b.width, height: b.height, opacity: 1,
                hidden: t.decor ? (horizontal ? b.width : b.height) <= 0 : t.hidden });
        });
    }
    function tileInfo() {
        return tiles.map(t => {
            const s = slotByTileId(t.id);
            return {
                id: t.id, type: t.type, contract: t.contract, decor: t.decor, items: t.items,
                x: s ? s.x : 0, y: s ? s.y : 0, width: s ? s.width : 0, height: s ? s.height : 0,
                hidden: s ? !s.visible : true, opacity: s ? s.opacity : 1,
                view: s && s.source ? s.source.toString().split("/").slice(-1)[0] : "",
            };
        });
    }
    // What can be clicked, by what it is: every visible item with a `hitRole` ("slot:2",
    // "window:<key>"), in window coordinates. Tests aim with this, so no layout is assumed.
    function targetInfo() {
        const out = [];
        const walk = (it) => {
            if (!it.visible || it.opacity <= 0) return;
            if (typeof it.hitRole === "string" && it.hitRole !== "" && it.width > 0 && it.height > 0) {
                const p = it.mapToItem(null, 0, 0);
                out.push({ role: it.hitRole, x: p.x, y: p.y, width: it.width, height: it.height });
            }
            for (const k of it.children) walk(k);
        };
        walk(regionLayer);
        return out;
    }
    function regionInfo() {
        const out = [];
        for (const t of tiles) {
            if (t.decor) continue;
            const s = slotByTileId(t.id);
            if (!s) continue;
            if (s.isSystem && s.item && typeof s.item.subRegions === "function") {
                for (const sr of s.item.subRegions(s.x, s.y, s.opacity)) out.push(sr);
            } else {
                out.push({
                    name: s.name, tileId: t.id, type: t.type,
                    x: s.x, y: s.y, width: s.width, height: s.height,
                    hidden: !s.visible, opacity: s.opacity,
                    view: s.source ? s.source.toString().split("/").slice(-1)[0] : "",
                    peekWidth: s.item && typeof s.item.peekWidth === "number" ? s.item.peekWidth : 0,
                });
            }
        }
        return out;
    }

    Item {
        id: regionLayer
        anchors.fill: parent
        z: 1

        ExpandedPanel {
            id: expandedPanel
            z: 2
            host: bar
            edge: bar.edge
            thickness: bar.thickness
            barWidth: bar.width
            barHeight: bar.height
            motionTokens: bar.barState.motionTokens
            expState: exp
            contract: bar.expContract
            look: bar.expLook
            expWidth: bar.expWidth
            overlay: bar.expOverlay
            expansion: bar.expansion
            expFrom: bar.expFrom
            panelRect: bar.panelRect
        }

        Repeater {
            id: regionRepeater
            model: bar.tiles
            BarRegionSlot { bar: bar }
        }
    }

    FocusScope {
        id: barKeyScope
        anchors.fill: parent
        z: 4
        enabled: bar.barFocused && bar.expName === ""
        Keys.onPressed: (e) => {
            if (!bar.barFocused || bar.expName !== "") return;
            if (e.key === Qt.Key_Escape) {
                bar.exitBarFocus();
                e.accepted = true;
            } else if (e.key === Qt.Key_Tab || e.key === Qt.Key_Right || e.key === Qt.Key_Down || e.key === Qt.Key_J) {
                bar.stepBarFocus(1);
                e.accepted = true;
            } else if (e.key === Qt.Key_Backtab || e.key === Qt.Key_Left || e.key === Qt.Key_Up || e.key === Qt.Key_H) {
                bar.stepBarFocus(-1);
                e.accepted = true;
            } else if (e.key === Qt.Key_Home) {
                bar.barFocusIndex = 0;
                e.accepted = true;
            } else if (e.key === Qt.Key_End) {
                bar.barFocusIndex = Math.max(0, bar.focusItems.length - 1);
                e.accepted = true;
            } else if (e.key === Qt.Key_Return || e.key === Qt.Key_Enter || e.key === Qt.Key_Space) {
                bar.activateFocusedItem(false);
                e.accepted = true;
            } else if (e.key === Qt.Key_M) {
                bar.activateFocusedItem(true);
                e.accepted = true;
            } else if (e.key === Qt.Key_Plus || e.key === Qt.Key_Equal) {
                bar.stepFocusedLevel("up");
                e.accepted = true;
            } else if (e.key === Qt.Key_Minus) {
                bar.stepFocusedLevel("down");
                e.accepted = true;
            }
        }

        Item {
            id: focusOverlay
            visible: bar.barFocused && bar.expName === "" && bar.focusedItem !== null
            readonly property var fi: bar.focusedItem
            readonly property bool darkTile: fi !== null && fi.name === "theme" && Tokens.ok && Tokens.t.scheme === "light"
            readonly property bool lightTileInDark: fi !== null && fi.name === "theme" && Tokens.ok && Tokens.t.scheme === "dark"
            readonly property color tint: !Tokens.ok ? "transparent" : (darkTile ? Tokens.t.color.wellInk : lightTileInDark ? Tokens.t.color.well : Tokens.t.color.ink)
            readonly property real r: Tokens.ok ? (fi && ["DockRow.qml", "TileButton.qml", "header"].includes(fi.view) ? Tokens.t.radius.small : Tokens.t.radius.plate) : 4
            x: !fi ? 0 : (bar.horizontal ? fi.x : fi.x + bar.padding)
            y: !fi ? 0 : (bar.horizontal ? fi.y + bar.padding : fi.y)
            width: !fi ? 0 : (bar.horizontal ? fi.width : Math.max(0, fi.width - bar.padding - bar.padding))
            height: !fi ? 0 : (bar.horizontal ? Math.max(0, fi.height - bar.padding - bar.padding) : fi.height)

            Rectangle {
                anchors.fill: parent
                radius: focusOverlay.r
                color: focusOverlay.tint
                opacity: 0.22
            }
            Rectangle {
                anchors.fill: parent
                radius: focusOverlay.r
                color: "transparent"
                border.width: Tokens.ok ? Tokens.t.border.plate : 1.5
                border.color: focusOverlay.tint
                opacity: 0.65
            }
        }
    }

    MouseArea {
        anchors.fill: parent
        visible: bar.maskOpen
        acceptedButtons: Qt.AllButtons
        onPressed: bar.exitBarFocus()
        onWheel: (w) => { w.accepted = true; }
    }
}
