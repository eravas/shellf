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

// One bar on one screen: the host of the skin's `bar` surface. It only reads the Contract
// objects it is given, and knows no skin: the layout, the views, the popover look, the
// thickness and the ground come from the SkinHost (skins/<name>/skin.json, layout.json).
//
// Regions: one per component in the layout, in its group (top, middle, bottom). A region
// loads the skin's view of that component, or the debug item (debug mode, or the skin's view
// failed to load). Its rect comes from regions.mjs `stack()` (the old Column's rules), or from
// the skin's regions object, which may set any region's rect at runtime (`rects`).
// The protocol between a region and its view:
//   view → host: `hidden` (takes no room), `preferredLength` (along the bar; else its
//                height), `popoverAnchor` (a rect in the view's coordinates; else the region)
//   host → view: `compact`, `edge` (every view declares both)
//
// In-bar expansion (Stage 10c; a skin's bar.expansion "inBar", for components in skin mode):
// an opened component expands inside this window instead of a popover surface. The window
// widens to the output's width once, before anything moves, and narrows once after the
// collapse has finished; its anchors stay (one edge, top, bottom) and its exclusive zone stays
// the bar's thickness, so windows never reflow. While wide, the window takes the keyboard
// (Exclusive), and a click anywhere off the panel closes it and goes no further. The panel's
// layout is regions.mjs expand(); how it moves, motionPlan() (skin tokens, appearance.motion).
PanelWindow {
    FrameProbe { name: "bar" }   // frames rendered, for the idle test (FrameMeter)
    id: bar
    required property string edge      // "left" | "right" (config has already validated it)
    required property var barState     // shell.qml: thickness (effective), compact, ground
    required property var contracts    // the Contract objects this bar may show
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
    // Wide only while an in-bar expansion is shown (and during its collapse).
    implicitWidth: wide ? wideWidth : thickness
    exclusiveZone: thickness
    // The bar's own surface follows the default mode. In skin mode the skin says whether the
    // bar draws its ground (its data's bar.color) or leaves it to its background surface.
    // A component in another mode draws its own background where it needs one (DebugItem
    // does, so debug stays readable anywhere).
    readonly property bool skinBar: M.modeFor(modes, "", skinHost.ok) === "skin"
    readonly property var skinBarData: skinHost.skinData && skinHost.skinData.bar ? skinHost.skinData.bar : null
    readonly property color groundColor: !skinBar ? "white" : barState.ground === "background" ? "transparent" : skinBarData ? skinBarData.color : "white"
    // The window is always transparent, with an alpha channel, and the ground is a strip the
    // bar's thickness across (Stage 10e, the owner's report). An in-bar expansion widens the
    // window to the whole output: everything outside the strip and the panel must show what
    // is under it. Before: the surface was created opaque (its colour was the solid ground),
    // so "transparent" while wide came out black; and the colour went back to the ground the
    // moment the collapse ended, while the window was still wide (one full-screen frame).
    // surfaceFormat.opaque: verified in Quickshell 0.3.2's types (QsSurfaceFormat).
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
    // None at rest; Exclusive while an in-bar expansion is open (a runtime change; verified
    // under Sway 1.12, docs/architecture.md API notes).
    WlrLayershell.keyboardFocus: expPhase === "opening" || expPhase === "open" ? WlrKeyboardFocus.Exclusive : WlrKeyboardFocus.None

    // Layout and spacing: the skin's in skin mode (layout.json's padding/gap, else its data's),
    // the default layout and debug spacing otherwise.
    readonly property var layout: skinBar ? skinHost.layout : SM.DEFAULT_LAYOUT
    readonly property real padding: skinBar ? (layout.padding ?? (skinBarData ? skinBarData.padding : 4)) : 4
    readonly property real gap: skinBar ? (layout.gap ?? (skinBarData ? skinBarData.gap : 8)) : 8
    readonly property var names: R.order(layout).filter(n => n in byName)

    // What each region's view reports (hidden, length): kept here so the default rects can
    // be computed in one pure call. Replaced as a whole, so bindings on it re-run.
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

    // The skin's regions object (files.regions), one per bar; it may set `rects` (name → rect
    // in bar coordinates) at runtime. Created from the manifest's file, by URL.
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
    }
    function baseRect(name) {
        const own = regions && regions.rects ? regions.rects[name] : undefined;
        return own ?? defaultRects[name] ?? { x: 0, y: 0, width: thickness, height: 0, group: "" };
    }
    // Where a region is now: its collapsed rect, or between that and its expanded one.
    function rectFor(name) {
        const b = baseRect(name);
        if (!expansion || expProgress <= 0) return b;
        return R.lerpRect(b, expansion.rects[name] ?? b, expProgress);
    }
    function hasOwnRect(name) { return !!(regions && regions.rects && regions.rects[name]); }
    // A rect's x in the window, measured from the bar's edge (rects are edge-relative).
    function edgeX(r) { return R.onEdge(r, edge, width).x; }

    // Group frames (Stage 10d): the skin's files.groupFrame, once per layout group, drawn
    // behind the group's regions around where they are now (rectFor: pushed or expanding
    // included) and around an expanded region's panel, so it moves and resizes with them.
    // null when the group shows nothing.
    readonly property string groupFrameUrl: skinBar ? skinHost.fileUrl("groupFrame") : ""
    // Every shown region's rect as it is now (pushed or expanding included).
    function shownRects() {
        const shown = {};
        for (const n of names) {
            const rep = reported[n];
            if (rep && !rep.hidden && rep.length > 0) shown[n] = rectFor(n);
        }
        return shown;
    }
    function groupRect(group) {
        const shown = shownRects();
        // An expanded region of this group counts with its panel: the frame wraps it, or (mode
        // overflow, Stage 10e) keeps the bar's width and lets it overflow sideways.
        const panel = expName !== "" && expProgress > 0 && baseRect(expName).group === group ? panelRect : null;
        const g = layout.groups.find(x => x.name === group);
        return R.frameRect(shown, group, g && g.frame ? g.frame : "wrap", panel);
    }

    // Components whose view isn't the generic item of their mode. Each gets `barWindow`.
    readonly property var debugFiles: ({ tray: "debug/TrayDebug.qml", storage: "debug/StorageDebug.qml" })

    // The open popover (one per bar): a contract name, or "". Presentation state only.
    property string popoverName: ""
    property var popoverAnchor: null   // the item's rect in output coordinates (popover.mjs)
    readonly property var popoverContract: byName[popoverName] ?? null

    // ---- In-bar expansion (Stage 10c). Presentation state only.
    readonly property var expansionCfg: barState.expansion   // the skin's manifest.bar, or null
    readonly property bool inBarSkin: skinBar && expansionCfg !== null && expansionCfg.expansion === "inBar"
    function inBarFor(name) { return inBarSkin && modeFor(name) === "skin"; }
    readonly property int wideWidth: screen ? screen.width : thickness
    property bool wide: false
    property string expName: ""          // the component shown expanded (also while collapsing)
    property string expPhase: "idle"     // idle | widening | opening | open | closing
    property real expProgress: 0         // 0 collapsed .. 1 expanded (the geometry)
    property real expFade: 1             // the panel's opacity (reduced motion fades)
    // The hand-over of a module that transforms (expandedOverlay, Stage 10e): the collapsed
    // view's opacity and the expanded content's (the frame stays: it is the growing plate).
    property real expRow: 1
    property real expContent: 1
    property var widthLog: []            // [{ width, progress, phase }] per configured width (tests)
    readonly property var expContract: byName[expName] ?? null
    readonly property var expLook: expName === "" ? null : skinPopover ?? debugPopover
    readonly property real expWidth: Math.min(expansionCfg ? expansionCfg.expansionWidth : 360, wideWidth)
    // Overlay (Stage 10e): the expanded view declares `expandedOverlay`; the panel's content
    // then covers its header row (the row becomes the control: brut's dock rows), the panel
    // is as tall as the content (at least the row), and the region is hidden while open.
    readonly property bool expOverlay: { const s = expName === "" ? null : regionFor(expName); return !!(s && s.item && s.item.expandedOverlay === true); }
    readonly property var expansion: expName === "" ? null : R.expand(
        names.reduce((m, n) => { m[n] = baseRect(n); return m; }, {}), expName,
        { x: expFrom ? expFrom.x : 0, width: Math.min(expWidth, wideWidth - (expFrom ? expFrom.x : 0)), height: expOverlay ? expCore.implicitHeight : baseRect(expName).height + expCore.implicitHeight }, { length: height, padding })
    // Where the panel starts: the module's own region, or (Stage 10e) the rect its view
    // declares as `expandFrom` (its plate, in the view's coordinates), so the module's plate
    // is what grows. Edge-relative, like every rect here.
    readonly property var expFrom: {
        if (expName === "") return null;
        const b = Object.assign({}, baseRect(expName), { x: 0 });
        const s = regionFor(expName);
        const f = s && s.item ? s.item["expandFrom"] : undefined;
        if (!f || !(f.width > 0) || !(f.height > 0)) return b;
        const fx = edge === "left" ? f.x : b.width - f.x - f.width;
        return { x: fx, y: b.y + f.y, width: f.width, height: f.height, group: b.group };
    }
    readonly property var panelRect: expFrom && expansion && expansion.panel ? R.lerpRect(expFrom, expansion.panel, expProgress) : { x: 0, y: 0, width: 0, height: 0 }

    function plan(dir) { return SM.motionPlan(barState.motion, expansionCfg ? expansionCfg.motion : null, dir); }
    readonly property var easings: ({ linear: Easing.Linear, outCubic: Easing.OutCubic, inOutCubic: Easing.InOutCubic,
        outQuad: Easing.OutQuad, inOutQuad: Easing.InOutQuad, outBack: Easing.OutBack })

    // The hand-over between a transforming module's collapsed view and its expanded content
    // (overlay only; otherwise both stay 1). Full motion: the skin's crossfade timings (brut:
    // changes.md §4), else at once. Reduced: the row fades over fadeMs, the content with the
    // panel's fade. None: at once.
    function handOver(dir, pl) {
        rowFade.stop(); contentFade.stop();
        if (!expOverlay) { expRow = 1; expContent = 1; return; }
        const cf = pl.crossfade;
        if (dir === "open") {
            rowFade.go(1, 0, 0, cf ? cf.rowOutMs : pl.fadeMs);
            contentFade.go(0, 1, cf ? cf.contentInDelayMs : 0, cf ? cf.contentInMs : 0);
        } else {
            contentFade.go(1, 0, 0, cf ? cf.contentOutMs : 0);
            rowFade.go(0, 1, cf ? cf.rowInDelayMs : 0, cf ? cf.rowInMs : pl.fadeMs);
        }
    }
    SequentialAnimation {
        id: rowFade
        function go(from, to, delay, ms) {
            bar.expRow = from;
            if (delay + ms <= 0) { bar.expRow = to; return; }
            rowPause.duration = delay; rowAnim.from = from; rowAnim.to = to; rowAnim.duration = ms;
            start();
        }
        PauseAnimation { id: rowPause }
        NumberAnimation { id: rowAnim; target: bar; property: "expRow" }
    }
    SequentialAnimation {
        id: contentFade
        function go(from, to, delay, ms) {
            bar.expContent = from;
            if (delay + ms <= 0) { bar.expContent = to; return; }
            contentPause.duration = delay; contentAnim.from = from; contentAnim.to = to; contentAnim.duration = ms;
            start();
        }
        PauseAnimation { id: contentPause }
        NumberAnimation { id: contentAnim; target: bar; property: "expContent" }
    }
    function expandIn(name) {
        expAnim.stop();
        const swap = expName !== "" && expName !== name;
        expName = name;
        if (swap) { expProgress = 0; expFade = 1; }
        if (wide && width === wideWidth) { startExpand(); return; }
        expPhase = "widening";
        wide = true;
        widenDeadline.restart();
    }
    function startExpand() {
        widenDeadline.stop();
        if (expPhase !== "widening" && expPhase !== "closing" && expPhase !== "open") return;
        expNotice = "";
        expPhase = "opening";
        const pl = plan("expand");
        handOver("open", pl);
        if (pl.geometryMs > 0) { expAnim.run("expProgress", pl.geometryMs, 1, pl.curve ?? pl.easing); return; }
        expProgress = 1;
        if (pl.fadeMs > 0) { expFade = 0; expAnim.run("expFade", pl.fadeMs, 1, pl.easing); return; }
        expPhase = "open";
    }
    function collapse() {
        if (expName === "" || expPhase === "closing") return;
        widenDeadline.stop();
        if (expPhase === "widening") { finishCollapse(); return; }
        expPhase = "closing";
        const pl = plan("collapse");
        handOver("close", pl);
        if (pl.geometryMs > 0) expAnim.run("expProgress", pl.geometryMs, 0, pl.curve ?? pl.easing);
        else if (pl.fadeMs > 0) expAnim.run("expFade", pl.fadeMs, 0, pl.easing);
        else finishCollapse();
    }
    function finishCollapse() {
        expAnim.stop();
        rowFade.stop(); contentFade.stop();
        expRow = 1;
        expContent = 1;
        expProgress = 0;
        expFade = 1;
        expName = "";
        expPhase = "idle";
        wide = false;
    }
    // Every configured width change (not repeats), with where the expansion stood: the test
    // checks there are two per cycle, both at progress 0.
    onWidthChanged: {
        const last = widthLog.length > 0 ? widthLog[widthLog.length - 1].width : -1;
        if (width !== last) widthLog = widthLog.concat([{ width, progress: expProgress, phase: expPhase }]).slice(-16);
        if (wide && width === wideWidth && expPhase === "widening") startExpand();
    }
    // Bounded (Stage 10d): if the compositor hasn't applied the wide size within 500 ms, the
    // module doesn't open (no half-drawn panel clipped to the narrow bar): the bar goes back
    // to its own width as it was, and `expNotice` says why (dump, log) until the next open
    // that succeeds. A configure arriving later is ignored (the phase is no longer widening).
    property string expNotice: ""
    Timer {
        id: widenDeadline
        interval: 500
        onTriggered: {
            if (bar.expPhase !== "widening") return;
            const name = bar.expName;
            bar.expNotice = `the compositor did not apply the wide bar within ${interval} ms; ${name} was not opened`;
            console.warn(`shellf bar: ${bar.expNotice}`);
            bar.popoverName = "";
            bar.finishCollapse();
            bar.transitions.popoverClose(name);
        }
    }
    NumberAnimation {
        id: expAnim
        target: bar
        // curve: an easing name, or (Stage 10e) a cubic-bezier [x1, y1, x2, y2].
        function run(prop, ms, target, curve) {
            stop();
            expAnim.property = prop;
            expAnim.duration = ms;
            expAnim.from = bar[prop];
            expAnim.to = target;
            if (Array.isArray(curve)) {
                expAnim.easing.type = Easing.BezierSpline;
                expAnim.easing.bezierCurve = [curve[0], curve[1], curve[2], curve[3], 1, 1];
            } else expAnim.easing.type = bar.easings[curve] ?? Easing.OutCubic;
            expAnim.start();
        }
        onFinished: {
            if (bar.expPhase === "opening") bar.expPhase = "open";
            else if (bar.expPhase === "closing") bar.finishCollapse();
        }
    }

    // Opens `name`'s popover at its region; false if this bar has no such component. Clicks
    // and IPC both come here. The view's popoverAnchor wins; a hidden region (or a component
    // the layout leaves out) anchors at the top of the bar's padding.
    function openPopover(name) {
        const c = byName[name];
        if (!c) return false;
        const s = regionFor(name);
        const a = s && s.item && s.item.popoverAnchor ? s.item.popoverAnchor : null;
        const p = s ? (a ? s.item.mapToItem(null, a.x, a.y) : s.mapToItem(null, 0, 0)) : null;
        popoverAnchor = P.anchorRect(edge, screen ? screen.width : 0, thickness,
            s ? { x: p.x, y: p.y, width: a ? a.width : s.width, height: a ? a.height : s.height, visible: s.visible } : null, padding);
        popoverName = name;
        if (inBarFor(name)) expandIn(name);
        else if (expName !== "") finishCollapse();
        transitions.popoverOpen(name, popoverAnchor);
        // Role "open": what a component wants while its popover shows (network: scan).
        for (const x of (c.actions ?? []).filter(x => x.role === "open" && x.enabled)) c.invoke(x.id, x.arg);
        return true;
    }
    function togglePopover(name) {
        if (popoverName === name) closePopover();
        else openPopover(name);
    }
    // Closing runs the contract's "dismiss" actions first (a pending power confirm is
    // cancelled, never left armed behind a closed popover; network scanning stops).
    function closePopover() {
        const c = popoverContract;
        const was = popoverName;
        popoverName = "";
        collapse();
        if (was !== "") transitions.popoverClose(was);
        for (const d of c ? (c.actions ?? []).filter(a => a.role === "dismiss" && a.enabled) : []) c.invoke(d.id, d.arg);
    }

    // One popover window per look: debug's, and the skin's (files.popover, created by URL
    // with host, skin data and the bindings below). The open component's mode picks which.
    DebugPopover {
        id: debugPopover
        host: bar
        contract: bar.popoverContract && !bar.inBarFor(bar.popoverName) && (bar.modeFor(bar.popoverName) !== "skin" || !bar.skinPopover) ? bar.popoverContract : null
        anchorRect: bar.popoverAnchor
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
        if (!o) { console.warn(`shellf bar: the skin's popover failed: ${c.errorString()}`); return; }
        o.contract = Qt.binding(() => bar.popoverContract && bar.modeFor(bar.popoverName) === "skin" && !bar.inBarFor(bar.popoverName) ? bar.popoverContract : null);
        o.anchorRect = Qt.binding(() => bar.popoverAnchor);
        skinPopover = o;
    }
    // The open popover's geometry and focus, for the dump ({} when none is shown).
    function popoverInfo() {
        if (expName !== "") {
            const pp = expPanel.mapToItem(null, 0, 0);
            return Object.assign({ mode: "inBar", component: expName, phase: expPhase, progress: expProgress, fade: expFade,
                panel: { x: pp.x, y: pp.y, width: expPanel.width, height: expPanel.height }, target: expansion ? expansion.panel : null,
                from: expFrom, overlay: expOverlay, row: expRow, content: expContent,
                top: expansion && expansion.panel ? expansion.panel.y : 0, side: 0, barWidth: width, widthLog,
                shadow: { ready: expShadow.status === Image.Ready, visible: expShadow.visible, own: expShadow.own, border: expShadow.r } }, expCore.info());
        }
        const w = debugPopover.visible ? debugPopover : skinPopover && skinPopover.visible ? skinPopover : null;
        return Object.assign({ widthLog }, w ? w.info() : {});
    }
    // The spacer (Stage 10e, files.spacer): the skin's view of the free span after the top
    // group (regions.mjs freeSpan), the bar's width, behind the regions; it follows a push or
    // an expansion. Decoration only: it takes no input. View API: `skin`, `compact`, `edge`.
    readonly property string spacerUrl: skinBar ? skinHost.fileUrl("spacer") : ""
    readonly property var spacerSpan: R.freeSpan(shownRects(), { length: height, padding })
    // Every region, for the dump: where it is, what it shows.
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
                rectFrom: hasOwnRect(n) ? "skin" : "layout" };
        });
    }

    // A click outside the open popover closes it and goes no further. While a popover is
    // open, a transparent surface covers this screen under it: layer Top, below the
    // popover's Overlay (notification popups and the polkit dialog are Overlay too, so they
    // stay clickable). It takes the press, so the window underneath never sees it. It
    // exists only while a popover is open. Other screens are not covered.
    LazyLoader {
        active: bar.popoverName !== "" && !bar.inBarFor(bar.popoverName)
        PanelWindow {
            FrameProbe { name: "dismiss" }   // frames rendered, for the idle test (FrameMeter)
            screen: bar.screen
            anchors {
                left: true
                right: true
                top: true
                bottom: true
            }
            exclusionMode: ExclusionMode.Ignore
            color: "transparent"
            WlrLayershell.namespace: "shellf-dismiss"
            WlrLayershell.layer: WlrLayer.Top
            WlrLayershell.keyboardFocus: WlrKeyboardFocus.None
            MouseArea {
                anchors.fill: parent
                acceptedButtons: Qt.AllButtons
                onPressed: bar.closePopover()
            }
        }
    }

    // `skin` needs a usable skin; without one it is debug (debug stays the fallback).
    function modeFor(name) {
        return M.modeFor(modes, name, skinHost.ok);
    }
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
        // Above the catcher. Inside: regions (z 0), the shadow (1), the panel (2), and the
        // expanded region's view (3), the panel's header row. While expanded, regions take no
        // input (the catcher closes).
        z: 1
        // The panel: the skin's 9-slice shadow (common/shadow.png, scripts/gen-shadow.mjs), the
        // look's surface, and PopoverCore with the look's delegates, laid out once at its final
        // size and revealed by the panel's clip. The expanded region's own view, its header row,
        // is drawn above (z), so the module stays itself.
        BorderImage {
            id: expShadow
            // The skin's files.shadow (Stage 10e; its offsets are in the image), else common's
            // (gen-shadow.mjs, drawn 4 px down). The 9-slice border follows from the image's
            // size (square, 2·border + 2); a skin image that fails to load falls back.
            readonly property string skinUrl: bar.skinBar ? bar.skinHost.fileUrl("shadow") : ""
            property bool skinFailed: false
            onSkinUrlChanged: skinFailed = false
            readonly property bool own: skinUrl !== "" && !skinFailed
            readonly property int r: status === Image.Ready && sourceSize.width > 2 ? (sourceSize.width - 2) / 2 : 16
            onStatusChanged: if (status === Image.Error && own) { console.warn(`shellf bar: the skin's shadow ${skinUrl} did not load; using the common one`); skinFailed = true; }
            z: 1
            visible: bar.expName !== "" && bar.expProgress > 0
            x: expPanel.x - r
            y: expPanel.y - r + (own ? 0 : 4)
            width: expPanel.width + 2 * r
            height: expPanel.height + 2 * r
            opacity: bar.expFade
            source: own ? skinUrl : "common/shadow.png"
            border { left: r; right: r; top: r; bottom: r }
        }
        Item {
            id: expPanel
            z: 2
            visible: bar.expName !== "" && (bar.expProgress > 0 || (bar.expPhase !== "idle" && bar.expPhase !== "widening"))
            // lift (Stage 10e, the skin's motion): away from the bar and along it, by progress.
            readonly property var lift: bar.expansionCfg && bar.expansionCfg.motion && bar.expansionCfg.motion.lift ? bar.expansionCfg.motion.lift : [0, 0]
            x: (bar.edge === "left" ? bar.panelRect.x : bar.width - bar.panelRect.x - bar.panelRect.width) + (bar.edge === "left" ? lift[0] : -lift[0]) * bar.expProgress
            y: bar.panelRect.y + lift[1] * bar.expProgress
            width: bar.panelRect.width
            height: bar.panelRect.height
            clip: true
            opacity: bar.expFade
            // Wheel and clicks on the panel stay in it (not the catcher's close), except on the
            // module's own view, its header row (above it, but disabled while expanded): there a
            // press closes it, as a click on the module does.
            MouseArea {
                anchors.fill: parent
                acceptedButtons: Qt.AllButtons
                onPressed: (m) => {
                    const onModule = m.y < expCore.y && (bar.edge === "left" ? m.x < bar.thickness : m.x >= width - bar.thickness);
                    if (onModule) bar.closePopover();
                }
                onWheel: (w) => { w.accepted = true; }
            }
            Rectangle {
                anchors.fill: parent
                color: bar.expLook ? bar.expLook.surfaceColor : "white"
            }
            // The look's frame fills the panel as it is now (Stage 10e), not the content's final
            // size: a module that transforms keeps its plate's border and corners while it grows.
            Loader {
                id: expFrame
                anchors.fill: parent
                sourceComponent: bar.expLook ? bar.expLook.frame : null
                property bool takesCtx: false
                onLoaded: takesCtx = expCore.opt(item, "ctx") !== undefined
                Binding { target: expFrame.item; property: "ctx"; value: ({ contract: bar.expContract }); when: expFrame.status === Loader.Ready && expFrame.takesCtx }
            }
            PopoverCore {
                id: expCore
                readonly property var hr: bar.expansion ? bar.expansion.header : null
                x: bar.edge === "left" ? 0 : expPanel.width - width
                y: hr && !bar.expOverlay ? hr.height : 0
                width: bar.expWidth
                height: bar.expansion && bar.expansion.panel ? bar.expansion.panel.height - y : 0
                host: bar
                contract: bar.expContract
                active: bar.expPhase === "opening" || bar.expPhase === "open"
                padding: bar.expLook ? bar.expLook.padding : 6
                rowSpacing: bar.expLook ? bar.expLook.rowSpacing : 4
                buttonSpacing: bar.expLook ? bar.expLook.buttonSpacing : 4
                frame: null   // drawn by expFrame above, at the panel's current size
                contentOpacity: bar.expOverlay ? bar.expContent : 1
                omit: bar.expLook ? bar.expLook.omit : null
                bodyFirst: bar.expLook ? bar.expLook.bodyFirst : null
                header: bar.expLook ? bar.expLook.header : null
                body: bar.expLook ? bar.expLook.body : null
                sectionHeader: bar.expLook ? bar.expLook.sectionHeader : null
                button: bar.expLook ? bar.expLook.button : null
                footer: bar.expLook ? bar.expLook.footer : null
            }
        }

        Repeater {
            id: regionRepeater
            model: bar.names

            // One region per component. Its view: the skin's (own file or generic) or debug.
            Loader {
                id: slot
                required property string modelData
                readonly property string name: modelData
                readonly property var contract: bar.byName[name]
                readonly property var rect: bar.rectFor(name)
                z: name === bar.expName ? 3 : 0
                enabled: bar.expName === ""
                // Measured from the bar's edge: while the window is wide (in-bar expansion) a
                // right-edge bar's regions stay at the screen's right.
                x: bar.edgeX(rect)
                y: rect.y
                width: rect.width
                height: bar.hasOwnRect(name) ? rect.height : undefined
                // A view the skin hides (battery absent, storage empty) takes no room.
                visible: !hiddenNow
                // A module that transforms into its expanded form (overlay) stays in place and
                // fades out while its plate grows; it fades back in as the plate shrinks.
                opacity: bar.expOverlay && bar.expName === name ? bar.expRow : 1
                readonly property bool hiddenNow: !!(item && item.hidden === true)
                // Host → view, if the view declares it (Stage 10e): it is the open module.
                property bool takesExpanded: false
                onLoaded: takesExpanded = item.expanded !== undefined
                Binding { target: slot.item; property: "expanded"; value: bar.expName === slot.name; when: slot.status === Loader.Ready && slot.takesExpanded }
                readonly property real lengthNow: !item ? 0 : typeof item.preferredLength === "number" && item.preferredLength >= 0 ? item.preferredLength : item.height
                onHiddenNowChanged: bar.report(name, hiddenNow, lengthNow)
                onLengthNowChanged: bar.report(name, hiddenNow, lengthNow)
                property string mode: bar.modeFor(name)
                readonly property string skinUrl: bar.skinHost.ok ? bar.skinHost.itemUrl(name) : ""
                property bool triedDebug: false

                function load(useDebug) {
                    triedDebug = useDebug;
                    takesExpanded = false;   // until the new view says (onLoaded)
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
                        // A component's own debug view failed: the generic one always works.
                        console.warn(`shellf: ${name} debug view failed to load; using DebugItem`);
                        setSource("debug/DebugItem.qml", { contract, width: rect.width, bar: bar, compact: bar.barState.compact, edge: bar.edge });
                    }
                }
            }
        }
        // The spacer (files.spacer): behind the regions, the free span after the top group.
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

        // Group frames: behind the regions (z −1), under the expanded panel and header.
        // Frame view API: `group` (top | middle | bottom), `skin` (data), `expanded` (a region
        // of this group is expanded); it may set `margin` (how far it reaches past the regions)
        // and, if it declares `rects` or `compact`, gets its members' rects relative to it and
        // the bar's compact state (Stage 10e).
        Repeater {
            id: frameRepeater
            model: bar.groupFrameUrl !== "" ? bar.layout.groups.map(g => g.name) : []
            Loader {
                id: frame
                required property string modelData
                readonly property var r: bar.groupRect(modelData)
                readonly property real m: item && typeof item.margin === "number" ? item.margin : 0
                readonly property bool expanded: bar.expName !== "" && bar.baseRect(bar.expName).group === modelData
                z: -1
                visible: r !== null && status === Loader.Ready
                x: r ? bar.edgeX(r) - m : 0
                y: r ? r.y - m : 0
                width: r ? r.width + 2 * m : 0
                height: r ? r.height + 2 * m : 0
                // The group's shown regions relative to the frame's rect (Stage 10e; a view that
                // declares `rects` gets them, e.g. to draw around part of the group).
                readonly property var members: R.membersIn(bar.shownRects(), modelData, r)
                Component.onCompleted: setSource(bar.groupFrameUrl, { group: modelData, skin: bar.skinHost.skinData, expanded })
                Binding { target: frame.item; property: "expanded"; value: frame.expanded; when: frame.status === Loader.Ready }
                // Whether the view declares them, decided once it's loaded (reading the property in
                // `when` while the Binding writes it would loop).
                property bool takesRects: false
                property bool takesCompact: false
                onLoaded: { takesRects = item.rects !== undefined; takesCompact = item.compact !== undefined; }
                Binding { target: frame.item; property: "rects"; value: frame.members; when: frame.status === Loader.Ready && frame.takesRects }
                Binding { target: frame.item; property: "compact"; value: bar.barState.compact; when: frame.status === Loader.Ready && frame.takesCompact }
                onStatusChanged: if (status === Loader.Error) console.warn(`shellf bar: the skin's group frame failed to load`)
            }
        }
    }

    // In-bar expansion: a click anywhere off the panel (the rest of the wide window, the bar,
    // other regions) closes it and goes no further.
    MouseArea {
        anchors.fill: parent
        visible: bar.expName !== ""
        acceptedButtons: Qt.AllButtons
        onPressed: bar.closePopover()
        onWheel: (w) => { w.accepted = true; }
    }
}
