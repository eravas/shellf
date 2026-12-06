pragma ComponentBehavior: Bound

import QtQuick
import "common"
import Quickshell
import Quickshell.Wayland
import "debug"
import "common/popover.mjs" as P
import "common/regions.mjs" as R
import "common/skinmanifest.mjs" as SM
import "modes.mjs" as M

// One bar on one screen: the host of the skin's `bar` surface. Reads Contract objects only
// and knows no skin: layout, views, popover look, thickness and ground come from SkinHost.
// In-bar expansion state machine lives in ExpansionState.qml; its panel in ExpandedPanel.qml.
PanelWindow {
    FrameProbe { name: "bar" }
    id: bar
    required property string edge      // "left" | "right"
    required property var barState     // shell.qml: thickness, compact, ground, expansion, motion
    required property var contracts    // Contract objects this bar may show
    required property var modes        // config.presentation
    required property var skinHost     // SkinHost.qml
    required property var transitions  // common/Transitions.qml

    readonly property int thickness: barState.thickness
    readonly property var byName: {
        const m = {};
        for (const c of contracts) m[c.name] = c;
        return m;
    }

    anchors {
        left: bar.edge === "left"
        right: bar.edge === "right"
        top: true
        bottom: true
    }
    implicitWidth: inBarSkin ? wideWidth : thickness
    exclusiveZone: thickness
    readonly property bool maskOpen: inBarSkin && exp.phase !== "idle" && exp.phase !== "closing"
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
        x: bar.inBarSkin && !bar.maskOpen ? (bar.edge === "left" ? 0 : bar.width - bar.stripMaskWidth) : 0
        y: 0
        width: bar.inBarSkin && !bar.maskOpen ? bar.stripMaskWidth : bar.width
        height: bar.height
    }

    readonly property bool skinBar: M.modeFor(modes, "", skinHost.ok) === "skin"
    readonly property var skinBarData: skinHost.skinData && skinHost.skinData.bar ? skinHost.skinData.bar : null
    readonly property color groundColor: !skinBar ? "white" : barState.ground === "background" ? "transparent" : skinBarData ? skinBarData.color : "white"

    surfaceFormat.opaque: false
    color: "transparent"
    Rectangle {
        x: bar.edge === "left" ? 0 : bar.width - bar.thickness
        width: bar.thickness
        height: bar.height
        color: bar.groundColor
    }

    WlrLayershell.namespace: "shellf"
    WlrLayershell.layer: WlrLayer.Top
    WlrLayershell.keyboardFocus: (exp.phase === "opening" || exp.phase === "open") && !expExternalHost ? WlrKeyboardFocus.Exclusive : WlrKeyboardFocus.None

    // Layout and spacing
    readonly property var layout: skinBar ? skinHost.layout : SM.DEFAULT_LAYOUT
    readonly property real padding: skinBar ? (layout.padding ?? (skinBarData ? skinBarData.padding : 4)) : 4
    readonly property real gap: skinBar ? (layout.gap ?? (skinBarData ? skinBarData.gap : 8)) : 8
    readonly property var names: R.order(layout).filter(n => n in byName)

    property var reported: ({})
    function report(name, hidden, length) {
        const o = reported[name];
        if (o && o.hidden === hidden && o.length === length) return;
        const m = Object.assign({}, reported);
        m[name] = { hidden, length };
        reported = m;
    }
    readonly property var defaultRects: R.stack({ groups: layout.groups.map(g => ({ name: g.name, components: g.components.filter(n => n in byName), gap: g.gap })) },
        reported, { length: height, thickness, padding, gap })

    // Optional skin regions object (files.regions)
    property var regions: null
    readonly property string regionsUrl: skinBar ? skinHost.fileUrl("regions") : ""
    onRegionsUrlChanged: rebuildRegions()
    function rebuildRegions() {
        if (regions) regions.destroy();
        regions = null;
        if (regionsUrl === "") return;
        const c = Qt.createComponent(regionsUrl);
        regions = c.status === Component.Ready ? c.createObject(bar, { host: bar, transitions: bar.transitions }) : null;
        if (!regions) console.warn(`shellf bar: the skin's regions object failed: ${c.errorString()}`);
        c.destroy();
    }
    function baseRect(name) {
        const own = regions && regions.rects ? regions.rects[name] : undefined;
        return own ?? defaultRects[name] ?? { x: 0, y: 0, width: thickness, height: 0, group: "" };
    }
    function rectFor(name) {
        const b = baseRect(name);
        if (!expansion || exp.progress <= 0) return b;
        return R.lerpRect(b, expansion.rects[name] ?? b, exp.progress);
    }
    function hasOwnRect(name) { return !!(regions && regions.rects && regions.rects[name]); }
    function edgeX(r) { return R.onEdge(r, edge, width).x; }

    // Group frames (files.groupFrame)
    readonly property string groupFrameUrl: skinBar ? skinHost.fileUrl("groupFrame") : ""
    readonly property var shownRectsMap: {
        const shown = {};
        for (const n of names) {
            const rep = reported[n];
            if (rep && !rep.hidden && rep.length > 0) shown[n] = rectFor(n);
        }
        return shown;
    }
    function shownRects() { return shownRectsMap; }
    function groupRect(group) {
        const panel = exp.name !== "" && exp.progress > 0 && baseRect(exp.name).group === group ? panelRect : null;
        const g = layout.groups.find(x => x.name === group);
        return R.frameRect(shownRectsMap, group, g && g.frame ? g.frame : "wrap", panel);
    }

    readonly property var debugFiles: ({ tray: "debug/TrayDebug.qml", storage: "debug/StorageDebug.qml", taskbar: "debug/TaskbarDebug.qml" })

    // Open popover / in-bar expansion routing
    property string popoverName: ""
    property var popoverAnchor: null
    readonly property var popoverContract: byName[popoverName] ?? null

    readonly property var expansionCfg: barState.expansion
    readonly property bool inBarSkin: skinBar && expansionCfg !== null && expansionCfg.expansion === "inBar"
    function inBarFor(name) { return inBarSkin && modeFor(name) === "skin"; }
    readonly property int wideWidth: screen ? screen.width : thickness
    readonly property alias wide: exp.wide
    readonly property alias expNotice: exp.notice
    readonly property var expContract: byName[exp.name] ?? null
    readonly property bool expExternalHost: expContract !== null && !!expContract.detail && expContract.detail.external === "swaync" && (expContract.state === "ok" || expContract.state === "dnd")
    readonly property var expLook: exp.name === "" ? null : skinPopover ?? debugPopover
    readonly property real expNearX: expFrom ? expFrom.x : 0
    readonly property real maxExpWidth: Math.max(thickness, wideWidth - expNearX - Math.max(padding, expNearX))
    readonly property real expWidth: {
        const base = Math.min(expansionCfg ? expansionCfg.expansionWidth : 360, maxExpWidth);
        if (!expLook || !expContract || typeof expLook.panelWidth !== "function") return base;
        const w = expLook.panelWidth(expContract, maxExpWidth);
        return typeof w === "number" && Number.isFinite(w) && w > 0
            ? Math.max(thickness, Math.min(Math.round(w), maxExpWidth))
            : base;
    }
    readonly property bool expOverlay: {
        const s = exp.name === "" ? null : regionFor(exp.name);
        return !!(s && s.item && s.item.expandedOverlay === true);
    }

    ExpansionState {
        id: exp
        wideWidth: bar.wideWidth
        barWidth: bar.width
        targetWidth: bar.expWidth
        motionMode: bar.barState.motion
        expansionCfg: bar.expansionCfg
        overlay: bar.expOverlay
        onWidenTimedOut: (failedName) => {
            bar.popoverName = "";
            bar.transitions.popoverClose(failedName);
        }
    }
    Connections {
        target: exp
        function onPhaseChanged() {
            if (exp.phase === "open" && bar.expExternalHost && !bar.expContract.detail.panelOpen) {
                bar.expContract.invoke("openPanel", {});
            }
        }
    }

    readonly property var expFrom: {
        if (exp.name === "") return null;
        const b = Object.assign({}, baseRect(exp.name), { x: 0 });
        const s = regionFor(exp.name);
        const f = s && s.item ? s.item["expandFrom"] : undefined;
        if (!f || !(f.width > 0) || !(f.height > 0)) return b;
        const fx = edge === "left" ? f.x : b.width - f.x - f.width;
        return { x: fx, y: b.y + f.y, width: f.width, height: f.height, group: b.group };
    }
    readonly property var frameHeadrooms: {
        void bar.barState.compact;
        const m = {};
        for (let i = 0; i < frameRepeater.count; i++) {
            const f = frameRepeater.itemAt(i);
            if (f && f.topOverflow > 0) m[f.modelData] = f.topOverflow;
        }
        return m;
    }
    readonly property var expansion: exp.name === "" ? null : R.expand(
        names.reduce((m, n) => { m[n] = baseRect(n); return m; }, {}), exp.name,
        { x: expNearX, width: expWidth, height: expOverlay ? expandedPanel.coreImplicitHeight : baseRect(exp.name).height + expandedPanel.coreImplicitHeight },
        { length: height, padding, gap, headroom: frameHeadrooms })
    readonly property var panelRect: expFrom && expansion && expansion.panel ? R.lerpRect(expFrom, expansion.panel, exp.progress) : { x: 0, y: 0, width: 0, height: 0 }

    signal popoverOpening()
    function openPopover(name) {
        const c = byName[name];
        if (!c) return false;
        const s = regionFor(name);
        if (s && s.item && s.item.expandable === false) return false;
        popoverOpening();
        const prev = popoverContract;
        if (prev && prev !== c) {
            for (const d of (prev.actions ?? []).filter(a => a.role === "dismiss" && a.enabled)) prev.invoke(d.id, d.arg);
        }
        const a = s && s.item && s.item.popoverAnchor ? s.item.popoverAnchor : null;
        const p = s ? (a ? s.item.mapToItem(null, a.x, a.y) : s.mapToItem(null, 0, 0)) : null;
        const stripX = edge === "right" ? width - thickness : 0;
        popoverAnchor = P.anchorRect(edge, screen ? screen.width : 0, thickness,
            s ? { x: p.x - stripX, y: p.y, width: a ? a.width : s.width, height: a ? a.height : s.height, visible: s.visible } : null, padding);
        popoverName = name;
        if (inBarFor(name)) exp.expandIn(name);
        else if (exp.name !== "") exp.finishCollapse();
        transitions.popoverOpen(name, popoverAnchor);
        for (const x of (c.actions ?? []).filter(x => x.role === "open" && x.enabled)) c.invoke(x.id, x.arg);
        return true;
    }
    function togglePopover(name) {
        if (popoverName === name) closePopover();
        else openPopover(name);
    }
    function closePopover() {
        const c = popoverContract;
        const was = popoverName;
        popoverName = "";
        exp.collapse();
        if (was !== "") transitions.popoverClose(was);
        for (const d of c ? (c.actions ?? []).filter(a => a.role === "dismiss" && a.enabled) : []) c.invoke(d.id, d.arg);
    }

    // Popover windows (for non-inBar skins / debug mode)
    readonly property var debugPopover: debugPopoverLoader.item
    readonly property bool wantDebugPopover: (popoverContract !== null && !inBarFor(popoverName) && (modeFor(popoverName) !== "skin" || !skinPopover))
        || (exp.name !== "" && !skinPopover)
    property bool debugPopoverLoaded: false
    onWantDebugPopoverChanged: if (wantDebugPopover) debugPopoverLoaded = true
    Component.onCompleted: if (wantDebugPopover) debugPopoverLoaded = true
    Loader {
        id: debugPopoverLoader
        active: bar.debugPopoverLoaded
        sourceComponent: DebugPopover {
            host: bar
            contract: bar.popoverContract && !bar.inBarFor(bar.popoverName) && (bar.modeFor(bar.popoverName) !== "skin" || !bar.skinPopover) ? bar.popoverContract : null
            anchorRect: bar.popoverAnchor
        }
    }
    property var skinPopover: null
    readonly property string skinPopoverUrl: skinHost.ok ? skinHost.fileUrl("popover") : ""
    onSkinPopoverUrlChanged: rebuildSkinPopover()
    function rebuildSkinPopover() {
        if (skinPopover) skinPopover.destroy();
        skinPopover = null;
        if (skinPopoverUrl === "") return;
        const c = Qt.createComponent(skinPopoverUrl);
        const o = c.status === Component.Ready ? c.createObject(bar, { host: bar, skin: skinHost.skinData }) : null;
        if (!o) { console.warn(`shellf bar: the skin's popover failed: ${c.errorString()}`); c.destroy(); return; }
        c.destroy();
        o.contract = Qt.binding(() => bar.popoverContract && bar.modeFor(bar.popoverName) === "skin" && !bar.inBarFor(bar.popoverName) ? bar.popoverContract : null);
        o.anchorRect = Qt.binding(() => bar.popoverAnchor);
        skinPopover = o;
    }

    // Introspection helpers for IPC dump
    function popoverInfo() {
        if (exp.name !== "") return expandedPanel.info();
        const w = debugPopover && debugPopover.visible ? debugPopover : skinPopover && skinPopover.visible ? skinPopover : null;
        return Object.assign({ widthLog: exp.widthLog }, w ? w.info() : {});
    }
    readonly property string spacerUrl: skinBar ? skinHost.fileUrl("spacer") : ""
    readonly property var spacerSpan: R.freeSpan(shownRectsMap, { length: height, padding })
    function spacerInfo() {
        return { shown: spacer.visible, x: spacer.x, y: spacer.y, width: spacer.width, height: spacer.height, z: spacer.z };
    }
    function frameInfo() {
        const out = [];
        for (let i = 0; i < frameRepeater.count; i++) {
            const f = frameRepeater.itemAt(i);
            if (f) out.push({ group: f.modelData, shown: f.visible && !!f.item && f.item.visible, x: f.x, y: f.y, width: f.width, height: f.height, z: f.z, expanded: f.expanded });
        }
        return out;
    }
    function regionInfo() {
        return names.map(n => {
            const s = regionFor(n);
            return { name: n, group: rectFor(n).group ?? "", x: s ? s.x : 0, y: s ? s.y : 0, width: s ? s.width : 0, height: s ? s.height : 0,
                hidden: s ? !s.visible : true, opacity: s ? s.opacity : 1, mode: modeFor(n), view: s && s.source ? s.source.toString().split("/").slice(-1)[0] : "",
                rectFrom: hasOwnRect(n) ? "skin" : "layout",
                peekWidth: s && s.item && typeof s.item.peekWidth === "number" ? s.item.peekWidth : 0 };
        });
    }

    DismissSurface {
        readonly property bool inBarMode: bar.inBarFor(bar.popoverName)
        active: bar.popoverName !== "" && (!inBarMode || Quickshell.screens.length > 1)
        screen: bar.screen
        excludeScreen: inBarMode ? bar.screen : null
        probeName: "dismiss"
        onDismissed: bar.closePopover()
    }

    function modeFor(name) { return M.modeFor(modes, name, skinHost.ok); }
    function regionFor(name) {
        for (let i = 0; i < regionRepeater.count; i++) {
            const r = regionRepeater.itemAt(i);
            if (r && r.name === name) return r;
        }
        return null;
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
            skinBar: bar.skinBar
            skinShadowUrl: bar.skinHost.fileUrl("shadow")
            expansionCfg: bar.expansionCfg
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
            model: bar.names

            Loader {
                id: slot
                required property string modelData
                readonly property string name: modelData
                readonly property var contract: bar.byName[name]
                readonly property var rect: bar.rectFor(name)
                z: name === exp.name ? 3 : (item && item.peeking === true ? 2 : 0)
                enabled: exp.name === ""
                x: bar.edgeX(rect)
                y: rect.y
                width: rect.width
                height: bar.hasOwnRect(name) ? rect.height : undefined
                visible: !hiddenNow
                opacity: bar.expOverlay && exp.name === name ? exp.row : 1
                readonly property bool hiddenNow: !!(item && item.hidden === true)
                property bool takesExpanded: false
                onLoaded: takesExpanded = item.expanded !== undefined
                Binding { target: slot.item; property: "expanded"; value: exp.name === slot.name; when: slot.status === Loader.Ready && slot.takesExpanded }
                readonly property real lengthNow: !item ? 0 : typeof item.preferredLength === "number" && item.preferredLength >= 0 ? item.preferredLength : item.height
                onHiddenNowChanged: bar.report(name, hiddenNow, lengthNow)
                onLengthNowChanged: bar.report(name, hiddenNow, lengthNow)
                property string mode: bar.modeFor(name)
                readonly property string skinUrl: bar.skinHost.ok ? bar.skinHost.itemUrl(name) : ""
                property bool triedDebug: false

                function load(useDebug) {
                    triedDebug = useDebug;
                    takesExpanded = false;
                    const debugOwn = bar.debugFiles[name];
                    const skin = !useDebug && mode === "skin" && skinUrl !== "";
                    const file = skin ? skinUrl : (debugOwn ?? "debug/DebugItem.qml");
                    const own = skin ? bar.skinHost.ownItem(name) : !!debugOwn;
                    const props = { contract, width: rect.width, compact: bar.barState.compact, edge: bar.edge };
                    if (own) props.barWindow = bar;
                    else props.bar = bar;
                    if (skin) props.skin = bar.skinHost.skinData;
                    setSource(file, props);
                }
                Binding { target: slot.item; property: "compact"; value: bar.barState.compact; when: slot.status === Loader.Ready }
                Binding { target: slot.item; property: "edge"; value: bar.edge; when: slot.status === Loader.Ready }

                Component.onCompleted: load(false)
                onModeChanged: load(false)
                onSkinUrlChanged: load(false)
                onStatusChanged: {
                    if (status === Loader.Ready) bar.report(name, hiddenNow, lengthNow);
                    if (status !== Loader.Error) return;
                    if (!triedDebug) {
                        console.warn(`shellf: ${mode} view of ${name} failed to load; using debug`);
                        load(true);
                    } else if (source.toString().indexOf("debug/DebugItem.qml") < 0) {
                        console.warn(`shellf: ${name} debug view failed to load; using DebugItem`);
                        setSource("debug/DebugItem.qml", { contract, width: rect.width, bar: bar, compact: bar.barState.compact, edge: bar.edge });
                    }
                }
            }
        }

        Loader {
            id: spacer
            readonly property string url: bar.spacerUrl
            z: -1
            enabled: false
            x: bar.edge === "left" ? 0 : bar.width - bar.thickness
            y: bar.spacerSpan.y
            width: bar.thickness
            height: bar.spacerSpan.height
            visible: status === Loader.Ready && height > 0
            function load() {
                if (url === "") source = "";
                else setSource(url, { skin: bar.skinHost.skinData, compact: bar.barState.compact, edge: bar.edge });
            }
            Component.onCompleted: load()
            onUrlChanged: load()
            Binding { target: spacer.item; property: "compact"; value: bar.barState.compact; when: spacer.status === Loader.Ready }
            Binding { target: spacer.item; property: "edge"; value: bar.edge; when: spacer.status === Loader.Ready }
            onStatusChanged: if (status === Loader.Error) console.warn(`shellf bar: the skin's spacer failed to load`)
        }

        Repeater {
            id: frameRepeater
            model: bar.groupFrameUrl !== "" ? bar.layout.groups.map(g => g.name) : []
            Loader {
                id: frame
                required property string modelData
                readonly property var r: bar.groupRect(modelData)
                readonly property real m: item && typeof item.margin === "number" ? item.margin : 0
                readonly property real topOverflow: status === Loader.Ready && item && typeof item.topOverflow === "number" ? item.topOverflow : 0
                readonly property bool expanded: exp.name !== "" && bar.baseRect(exp.name).group === modelData
                z: -1
                visible: r !== null && status === Loader.Ready
                x: r ? bar.edgeX(r) - m : 0
                y: r ? r.y - m : 0
                width: r ? r.width + 2 * m : 0
                height: r ? r.height + 2 * m : 0
                readonly property var members: R.membersIn(bar.shownRectsMap, modelData, r)
                Component.onCompleted: setSource(bar.groupFrameUrl, { group: modelData, skin: bar.skinHost.skinData, expanded })
                Binding { target: frame.item; property: "expanded"; value: frame.expanded; when: frame.status === Loader.Ready }
                property bool takesRects: false
                property bool takesCompact: false
                onLoaded: { takesRects = item.rects !== undefined; takesCompact = item.compact !== undefined; }
                Binding { target: frame.item; property: "rects"; value: frame.members; when: frame.status === Loader.Ready && frame.takesRects }
                Binding { target: frame.item; property: "compact"; value: bar.barState.compact; when: frame.status === Loader.Ready && frame.takesCompact }
                onStatusChanged: if (status === Loader.Error) console.warn(`shellf bar: the skin's group frame failed to load`)
            }
        }
    }

    MouseArea {
        anchors.fill: parent
        visible: exp.phase !== "idle" && exp.phase !== "closing"
        acceptedButtons: Qt.AllButtons
        onPressed: bar.closePopover()
        onWheel: (w) => { w.accepted = true; }
    }
}
