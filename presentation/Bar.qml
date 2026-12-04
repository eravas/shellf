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
PanelWindow {
    FrameProbe { name: "bar" }   // frames rendered, for the idle test (FrameMeter)
    id: bar
    required property string edge      // "left" | "right" (config has already validated it)
    required property var barState     // shell.qml: thickness (effective), compact, ground
    required property var contracts    // the Contract objects this bar may show
    required property var modes        // config.presentation
    required property var skinHost     // SkinHost.qml
    required property var transitions  // common/Transitions.qml
    // Harness-only (SHELLF_TEST_POPOVER_PLACEMENT): the skin popover's placement, to test
    // "expandFromAnchor" before a skin uses it. "" = the look's own choice.
    property string popoverPlacementOverride: ""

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
    implicitWidth: thickness
    exclusiveZone: thickness
    // The bar's own surface follows the default mode. In skin mode the skin says whether the
    // bar draws its ground (its data's bar.color) or leaves it to its background surface.
    // A component in another mode draws its own background where it needs one (DebugItem
    // does, so debug stays readable anywhere).
    readonly property bool skinBar: M.modeFor(modes, "", skinHost.ok) === "skin"
    readonly property var skinBarData: skinHost.skinData && skinHost.skinData.bar ? skinHost.skinData.bar : null
    color: !skinBar ? "white" : barState.ground === "background" ? "transparent" : skinBarData ? skinBarData.color : "white"

    WlrLayershell.namespace: "shellf"
    WlrLayershell.layer: WlrLayer.Top
    WlrLayershell.keyboardFocus: WlrKeyboardFocus.None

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
    readonly property var defaultRects: R.stack({ groups: layout.groups.map(g => ({ name: g.name, components: g.components.filter(n => n in byName) })) },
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
    function rectFor(name) {
        const own = regions && regions.rects ? regions.rects[name] : undefined;
        return own ?? defaultRects[name] ?? { x: 0, y: 0, width: thickness, height: 0, group: "" };
    }
    function hasOwnRect(name) { return !!(regions && regions.rects && regions.rects[name]); }

    // Components whose view isn't the generic item of their mode. Each gets `barWindow`.
    readonly property var debugFiles: ({ tray: "debug/TrayDebug.qml", storage: "debug/StorageDebug.qml" })

    // The open popover (one per bar): a contract name, or "". Presentation state only.
    property string popoverName: ""
    property var popoverAnchor: null   // the item's rect in output coordinates (popover.mjs)
    readonly property var popoverContract: byName[popoverName] ?? null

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
        if (was !== "") transitions.popoverClose(was);
        for (const d of c ? (c.actions ?? []).filter(a => a.role === "dismiss" && a.enabled) : []) c.invoke(d.id, d.arg);
    }

    // One popover window per look: debug's, and the skin's (files.popover, created by URL
    // with host, skin data and the bindings below). The open component's mode picks which.
    DebugPopover {
        id: debugPopover
        host: bar
        contract: bar.popoverContract && (bar.modeFor(bar.popoverName) !== "skin" || !bar.skinPopover) ? bar.popoverContract : null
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
        o.contract = Qt.binding(() => bar.popoverContract && bar.modeFor(bar.popoverName) === "skin" ? bar.popoverContract : null);
        o.anchorRect = Qt.binding(() => bar.popoverAnchor);
        if (o.placementOverride !== undefined) o.placementOverride = Qt.binding(() => bar.popoverPlacementOverride);
        skinPopover = o;
    }
    // The open popover's geometry and focus, for the dump ({} when none is shown).
    function popoverInfo() {
        const w = debugPopover.visible ? debugPopover : skinPopover && skinPopover.visible ? skinPopover : null;
        return w ? w.info() : {};
    }
    // Every region, for the dump: where it is, what it shows.
    function regionInfo() {
        return names.map(n => {
            const s = regionFor(n);
            return { name: n, group: rectFor(n).group ?? "", x: s ? s.x : 0, y: s ? s.y : 0, width: s ? s.width : 0, height: s ? s.height : 0,
                hidden: s ? !s.visible : true, mode: modeFor(n), view: s && s.source ? s.source.toString().split("/").slice(-1)[0] : "",
                rectFrom: hasOwnRect(n) ? "skin" : "layout" };
        });
    }

    // A click outside the open popover closes it and goes no further. While a popover is
    // open, a transparent surface covers this screen under it: layer Top, below the
    // popover's Overlay (notification popups and the polkit dialog are Overlay too, so they
    // stay clickable). It takes the press, so the window underneath never sees it. It
    // exists only while a popover is open. Other screens are not covered.
    LazyLoader {
        active: bar.popoverName !== ""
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
                x: rect.x
                y: rect.y
                width: rect.width
                height: bar.hasOwnRect(name) ? rect.height : undefined
                // A view the skin hides (battery absent, storage empty) takes no room.
                visible: !hiddenNow
                readonly property bool hiddenNow: !!(item && item.hidden === true)
                readonly property real lengthNow: !item ? 0 : typeof item.preferredLength === "number" && item.preferredLength >= 0 ? item.preferredLength : item.height
                onHiddenNowChanged: bar.report(name, hiddenNow, lengthNow)
                onLengthNowChanged: bar.report(name, hiddenNow, lengthNow)
                property string mode: bar.modeFor(name)
                readonly property string skinUrl: bar.skinHost.ok ? bar.skinHost.itemUrl(name) : ""
                property bool triedDebug: false

                function load(useDebug) {
                    triedDebug = useDebug;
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
    }
}
