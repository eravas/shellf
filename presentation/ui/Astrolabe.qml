pragma ComponentBehavior: Bound

import QtQuick
import "astrolabe.mjs" as Astro
import "stepper.mjs" as Step

// Alchemical Celestial Astrolabe for Network (Air / Earth) popovers & Codex Liber I: the dial,
// the turning rete, and a star per network. A click, or Enter on the selected star, connects,
// disconnects or joins it. step() and activate() are the keyboard: in the popover the plate is a
// tab stop of its own (Tab goes star to star, clockwise, then on to the buttons); the Codex calls them.
Item {
    id: root

    property var contract: null
    property var networks: []
    property string activeSsid: ""
    property string kind: "wifi"
    property real plateSize: 216   // token-lint: allow (square astrolabe canvas diameter)
    // Keep the rete turning while shown; otherwise (appearance.motion) it sweeps in once.
    property bool orbit: false

    property string selected: ""     // the keyboard's star, by name: a rescan doesn't move it
    property string hovered: ""      // the star under the pointer, by name
    // The one star showing its whole name (the hovered one before the selected one). While there
    // is one, no other label shows, so a long name never covers or crowds another.
    readonly property string named: hovered !== "" ? hovered : selected
    readonly property var stars: Astro.clockwise(placed, plateSize, plateSize)
    signal picked(var action)        // what a star ran (a contract action); hosts close on `closes`
    signal used()                    // a key was handled here (the popover's idle timer)

    // To the next or previous star. Past either end: false, nothing selected, unless `wrap`.
    function step(delta, wrap) {
        selected = Step.stepName(stars.map(s => s.net.name), selected, delta, wrap);
        return selected !== "";
    }
    function activate() {
        const s = stars.find(x => x.net.name === selected);
        if (s) pick(s.net);
        return !!s;
    }
    // Each label as drawn, in window coordinates (the dump; tests).
    function labels() {
        const out = [];
        for (let i = 0; i < starRep.count; i++) {
            const it = starRep.itemAt(i);
            if (!it) continue;
            const l = it.labelItem, p = l.mapToItem(null, 0, 0);
            out.push({ name: it.modelData.net.name, shown: l.visible, x: p.x, y: p.y, width: l.width, height: l.height });
        }
        return out;
    }
    activeFocusOnTab: false
    Keys.onPressed: (e) => {
        if (e.key === Qt.Key_Tab) e.accepted = step(1, false);
        else if (e.key === Qt.Key_Backtab) e.accepted = step(-1, false);
        else if (e.key === Qt.Key_Right) e.accepted = step(1, true);
        else if (e.key === Qt.Key_Left) e.accepted = step(-1, true);
        else if (e.key === Qt.Key_Return || e.key === Qt.Key_Enter || e.key === Qt.Key_Space) e.accepted = activate();
        else return;
        if (e.accepted) used();
    }

    implicitWidth: plateSize
    implicitHeight: plateSize

    readonly property var tk: Tokens.ok ? Tokens.t : null
    readonly property var col: tk ? tk.color : null
    readonly property var placed: Astro.layout(networks, activeSsid, plateSize, plateSize,
        (name) => fm.advanceWidth(name) + 2, Math.ceil(fm.height))   // token-lint: allow (rounding slack so a fitting name isn't elided)

    BText { id: probe; visible: false; role: "mono"; size: "code" }
    FontMetrics { id: fm; font: probe.font }

    // Only a transform changes per frame (the rete's Canvas is painted once), and only while the
    // plate is on screen: the popover and the Codex unload it when they close.
    NumberAnimation {
        target: rete
        property: "rotation"
        running: root.visible && root.orbit
        from: 0
        to: 360   // token-lint: allow (a full turn, degrees)
        duration: 24000   // token-lint: allow (one orbit)
        loops: Animation.Infinite   // rest-ok: an open astrolabe turns (popover and Codex; owner, 2026-12-10)
    }
    NumberAnimation {
        id: sweep
        target: rete
        property: "rotation"
        from: -60   // token-lint: allow (rete sweep start, degrees)
        to: 0
        duration: 900   // token-lint: allow (one-shot rete sweep)
        easing.type: Easing.OutCubic   // token-lint: allow (one-shot rete sweep curve)
    }
    function sweepIn() { if (visible && !orbit) sweep.restart(); }
    onVisibleChanged: sweepIn()
    Component.onCompleted: sweepIn()

    function pick(net) {
        if (!contract) return;
        const a = (contract.actions ?? []).find(x => ["connect", "disconnect", "join", "setup"].includes(x.id) && x.arg && x.arg.name === net.name);
        if (a && contract.invoke(a.id, a.arg)) picked(a);
    }

    onPlacedChanged: dial.requestPaint()
    onKindChanged: dial.requestPaint()
    onColChanged: {
        dial.requestPaint();
        rete.requestPaint();
    }

    Rectangle {
        anchors.fill: parent
        color: root.col ? root.col.ground : "transparent"
        // Focused with no star selected: the plate itself shows it.
        readonly property bool ringed: root.activeFocus && root.selected === ""
        border.width: !root.tk ? 1 : ringed ? root.tk.space.panel.focusRing : root.tk.border.hairline
        border.color: !root.col ? "transparent" : ringed ? root.col.accent : root.col.line
        radius: root.tk ? root.tk.radius.small : 0

        Canvas {
            id: dial
            anchors.fill: parent
            onPaint: {
                if (!root.col || !root.tk) return;
                Astro.paintDial(getContext("2d"), width, height, root.col,
                    Tokens.alpha(root.col.ink, root.tk.opacity.dither), root.placed, root.kind);
            }
        }
        Canvas {
            id: rete
            anchors.fill: parent
            smooth: true
            onPaint: if (root.col) Astro.paintRete(getContext("2d"), width, height, root.col)
        }

        Repeater {
            model: Astro.cardinals(root.width, root.height)
            BText {
                required property var modelData
                x: Math.round(modelData.x - width / 2)   // token-lint: allow (centred)
                y: Math.round(modelData.y - height / 2)   // token-lint: allow (centred)
                role: "mono"; size: "rail"; weight: "bold"
                color: root.col ? root.col.inkGhost : "transparent"
                text: modelData.text
            }
        }
        Repeater {
            id: starRep
            model: root.placed
            Item {
                id: star
                required property var modelData
                readonly property bool active: modelData.active
                readonly property bool connecting: modelData.net.state === "Connecting"
                readonly property bool current: modelData.net.name === root.selected
                readonly property bool raised: root.named !== "" && modelData.net.name === root.named
                readonly property bool under: starMouse.containsMouse || labelMouse.containsMouse
                readonly property Item labelItem: label
                function leave() { if (root.hovered === modelData.net.name) root.hovered = ""; }
                onUnderChanged: if (under) root.hovered = modelData.net.name; else leave()
                Component.onDestruction: leave()   // a rescan rebuilds the stars
                anchors.fill: parent
                z: current ? 1 : raised ? 2 : 0   // token-lint: allow (the hovered star on top)

                Rectangle {
                    visible: star.current
                    x: star.modelData.x - width / 2   // token-lint: allow (centred on the star)
                    y: star.modelData.y - height / 2   // token-lint: allow (centred on the star)
                    width: 20   // token-lint: allow (selection ring)
                    height: width
                    radius: width / 2   // token-lint: allow (circle)
                    color: root.col ? root.col.ground : "transparent"
                    border.width: root.tk ? root.tk.space.panel.focusRing : 0
                    border.color: root.col ? root.col.accent : "transparent"
                }

                Rectangle {
                    x: star.modelData.x - width / 2   // token-lint: allow (centred on the star)
                    y: star.modelData.y - height / 2   // token-lint: allow (centred on the star)
                    width: star.active ? 12 : 9   // token-lint: allow (celestial node ring)
                    height: width
                    radius: width / 2   // token-lint: allow (circle)
                    color: root.col ? root.col.surface : "transparent"
                    border.width: 1.5   // token-lint: allow (node ring stroke)
                    border.color: root.col ? (star.active || star.connecting ? root.col.accent : root.col.inkMuted) : "transparent"

                    Rectangle {
                        anchors.centerIn: parent
                        width: star.active ? 4 : 3   // token-lint: allow (star core dot)
                        height: width
                        radius: width / 2   // token-lint: allow (circle)
                        color: root.col ? (star.active ? root.col.accent : root.col.inkMuted) : "transparent"
                    }
                }

                // The label on a patch of ground, so rings and the passing rete don't cross the text.
                Rectangle {
                    id: label
                    visible: root.named === "" || star.raised
                    readonly property var at: star.modelData.label
                    readonly property real full: Math.min(root.width - 8, Math.ceil(fm.advanceWidth(star.modelData.net.name ?? "")) + 8)   // token-lint: allow (room inside the plate and the box)
                    width: star.raised ? Math.max(at.width, full) : at.width
                    height: at.height
                    // Grows away from its star, then back inside the plate.
                    x: Math.max(4, Math.min(root.width - width - 4, at.x > star.modelData.x ? at.x : at.x + at.width - width))   // token-lint: allow (clear of the border)
                    y: at.y
                    radius: root.tk ? root.tk.radius.small : 0
                    color: !root.col ? "transparent" : star.current ? root.col.accent : star.raised ? root.col.recess : root.col.ground
                    BText {
                        anchors.fill: parent
                        role: "mono"; size: "code"
                        elide: Text.ElideMiddle
                        textFormat: Text.PlainText
                        horizontalAlignment: Text.AlignHCenter
                        color: !root.col ? "transparent" : star.current ? root.col.accentInk : star.active || star.raised ? root.col.ink : root.col.inkMuted
                        text: star.modelData.net.name ?? ""
                    }
                }

                MouseArea {
                    id: starMouse
                    hoverEnabled: true
                    x: star.modelData.x - width / 2   // token-lint: allow (centred on the star)
                    y: star.modelData.y - height / 2   // token-lint: allow (centred on the star)
                    width: 16   // token-lint: allow (star hit box)
                    height: width
                    cursorShape: Qt.PointingHandCursor
                    onClicked: root.pick(star.modelData.net)
                }
                MouseArea {
                    id: labelMouse
                    hoverEnabled: true
                    anchors.fill: label
                    cursorShape: Qt.PointingHandCursor
                    onClicked: root.pick(star.modelData.net)
                }
            }
        }
    }
}
