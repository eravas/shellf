pragma ComponentBehavior: Bound

import QtQuick
import "common"
import "ui"
import Quickshell
import Quickshell.Wayland
import "common/popover.mjs" as P
import "common/regions.mjs" as R

// One bar on one screen: hosts built-in presentation/ui/ tiles and in-bar expansion.
// Reads Contract objects only.
PanelWindow {
    FrameProbe { name: "bar" }
    id: bar
    required property string edge      // "left" | "right"
    required property var barState     // shell.qml: thickness, compact, ground, motionTokens, expansionWidth, motion
    required property var contracts    // Contract objects this bar may show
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
    implicitWidth: wideWidth
    exclusiveZone: thickness
    readonly property bool maskOpen: exp.phase !== "idle" && exp.phase !== "closing"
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
        x: !bar.maskOpen ? (bar.edge === "left" ? 0 : bar.width - bar.stripMaskWidth) : 0
        y: 0
        width: !bar.maskOpen ? bar.stripMaskWidth : bar.width
        height: bar.height
    }

    readonly property color groundColor: barState.ground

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
    WlrLayershell.keyboardFocus: (exp.phase === "opening" || exp.phase === "open") ? WlrKeyboardFocus.Exclusive : WlrKeyboardFocus.None

    readonly property var layout: R.DEFAULT_LAYOUT
    readonly property real padding: Tokens.ok ? Tokens.pick(Tokens.t.space.barPad, barState.compact) : 4
    readonly property real gap: padding
    readonly property var names: R.order(layout).filter(n => n in byName)

    property var reported: ({})
    function report(name, hidden, length) {
        const o = reported[name];
        if (o && o.hidden === hidden && o.length === length) return;
        const m = Object.assign({}, reported);
        m[name] = { hidden, length };
        reported = m;
    }
    readonly property var defaultRects: R.stack(
        { groups: layout.groups.map(g => ({ name: g.name, components: g.components.filter(n => n in byName), gap: g.gap })) },
        reported, { length: height, thickness, padding, gap }
    )

    function baseRect(name) {
        return defaultRects[name] ?? { x: 0, y: 0, width: thickness, height: 0, group: "" };
    }
    function rectFor(name) {
        const b = baseRect(name);
        if (!expansion || exp.progress <= 0) return b;
        return R.lerpRect(b, expansion.rects[name] ?? b, exp.progress);
    }
    function edgeX(r) { return R.onEdge(r, edge, width).x; }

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

    // Popover look definition (never mapped as its own window while contract === null)
    Popover {
        id: barPopover
        host: bar
    }

    property string popoverName: ""
    property var popoverAnchor: null
    readonly property var popoverContract: byName[popoverName] ?? null

    readonly property int wideWidth: screen ? screen.width : thickness
    readonly property alias wide: exp.wide
    readonly property alias expNotice: exp.notice
    readonly property alias expName: exp.name
    readonly property alias expRow: exp.row
    readonly property var expContract: byName[exp.name] ?? null
    readonly property var expLook: exp.name === "" ? null : barPopover
    readonly property real expNearX: expFrom ? expFrom.x : 0
    readonly property real maxExpWidth: Math.max(thickness, wideWidth - expNearX - Math.max(padding, expNearX))
    readonly property real expWidth: {
        const base = Math.min(barState.expansionWidth, maxExpWidth);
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
        motionTokens: bar.barState.motionTokens
        expansionWidth: bar.barState.expansionWidth
        overlay: bar.expOverlay
        onWidenTimedOut: (failedName) => {
            bar.popoverName = "";
            bar.transitions.popoverClose(failedName);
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
            if (f && f.topOverflow > 0) m[f.group] = f.topOverflow;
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
        exp.expandIn(name);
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

    // Introspection helpers for IPC dump
    function popoverInfo() {
        if (exp.name !== "") return expandedPanel.info();
        return { widthLog: exp.widthLog };
    }
    readonly property var spacerSpan: R.freeSpan(shownRectsMap, { length: height, padding })
    function spacerInfo() {
        return { shown: spacer.visible, x: spacer.x, y: spacer.y, width: spacer.width, height: spacer.height, z: spacer.z };
    }
    function frameInfo() {
        const out = [];
        for (let i = 0; i < frameRepeater.count; i++) {
            const f = frameRepeater.itemAt(i);
            if (f) out.push({ group: f.group, shown: f.visible, x: f.x, y: f.y, width: f.width, height: f.height, z: f.z, expanded: f.expanded });
        }
        return out;
    }
    function regionInfo() {
        return names.map(n => {
            const s = regionFor(n);
            return {
                name: n, group: rectFor(n).group ?? "", x: s ? s.x : 0, y: s ? s.y : 0, width: s ? s.width : 0, height: s ? s.height : 0,
                hidden: s ? !s.visible : true, opacity: s ? s.opacity : 1,
                view: s && s.source ? s.source.toString().split("/").slice(-1)[0] : "",
                peekWidth: s && s.item && typeof s.item.peekWidth === "number" ? s.item.peekWidth : 0,
            };
        });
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
        z: 1

        ExpandedPanel {
            id: expandedPanel
            z: 2
            host: bar
            edge: bar.edge
            thickness: bar.thickness
            barWidth: bar.width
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
            model: bar.names
            BarRegionSlot { bar: bar }
        }

        Rail {
            id: spacer
            z: -1
            enabled: false
            x: bar.edge === "left" ? 0 : bar.width - bar.thickness
            y: bar.spacerSpan.y
            width: bar.thickness
            height: bar.spacerSpan.height
            compact: bar.barState.compact
            edge: bar.edge
        }

        Repeater {
            id: frameRepeater
            model: bar.layout.groups.map(g => g.name)
            GroupFrame {
                id: frame
                required property string modelData
                readonly property var r: bar.groupRect(modelData)
                group: modelData
                expanded: exp.name !== "" && bar.baseRect(exp.name).group === modelData
                compact: bar.barState.compact
                rects: R.membersIn(bar.shownRectsMap, modelData, r)
                z: -1
                x: r ? bar.edgeX(r) - margin : 0
                y: r ? r.y - margin : 0
                width: r ? r.width + 2 * margin : 0
                height: r ? r.height + 2 * margin : 0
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
