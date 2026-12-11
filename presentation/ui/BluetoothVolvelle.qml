pragma ComponentBehavior: Bound

import QtQuick
import "bluetoothVolvelle.mjs" as V
import "stepper.mjs" as Step

// The Bluetooth plate (popover, Codex Liber II): a manuscript volvelle. Each paired device has a
// sector on the fixed ring; the disc turns to the chosen one and its window shows the battery,
// with the full name underneath. Keyboard as on the Astrolabe: step() and activate(), and in the
// popover the plate is a tab stop. A click turns the disc to a device; a click on the one it
// already points at (or on the disc), or Enter once one is selected, connects or disconnects.
// With nothing paired the ring is blank, and off it is dim; the disc then does the one thing
// there is to do: pair, or turn Bluetooth on.
Item {
    id: root

    property var contract: null
    property var devices: []
    property real plateSize: 252   // token-lint: allow (square volvelle diameter)
    property bool still: false     // appearance.motion: turn at once

    property string selected: ""   // by address: the keyboard's or the last clicked
    signal picked(var action)
    signal used()

    readonly property var tk: Tokens.ok ? Tokens.t : null
    readonly property var col: tk ? tk.color : null
    readonly property var shown: V.visibleDevices(devices)
    readonly property var stars: shown   // the Astrolabe's name for its tab stops
    // What the disc points at: the selected device, else the first connected one, else the first.
    readonly property int at: {
        const sel = shown.findIndex(d => d.address === selected);
        return sel >= 0 ? sel : Math.max(0, shown.findIndex(d => d.connected));
    }
    readonly property var device: shown[at] ?? null
    readonly property var detail: contract ? contract.detail ?? ({}) : ({})
    readonly property bool on: detail.enabled === true
    // What a click on the disc does when it isn't about a device.
    readonly property var idle: {
        const id = !on ? "togglePower" : device === null ? "pair" : "";
        return id === "" || !contract ? null : (contract.actions ?? []).find(a => a.id === id) ?? null;
    }
    readonly property bool linked: !!device && device.connected === true
    readonly property bool moving: !!device && (device.state === "Connecting" || device.state === "Disconnecting")
    readonly property var r: V.radii(plateSize)
    readonly property bool large: plateSize > 340   // token-lint: allow (the Codex's plate: larger type)
    readonly property real captionH: caption.implicitHeight + (tk ? tk.space.panel.rowSpacing : 0)

    implicitWidth: plateSize
    implicitHeight: plateSize + captionH

    function step(delta, wrap) {
        selected = Step.stepName(shown.map(d => d.address), selected, delta, wrap);
        return selected !== "";
    }
    function activate() {
        if (selected === "" || !device) return false;
        pick(device);
        return true;
    }
    function pick(d) {
        if (!contract) return;
        run((contract.actions ?? []).find(x => (x.id === "connect" || x.id === "disconnect") && x.arg && x.arg.address === d.address));
    }
    function run(a) {
        if (a && a.enabled && contract.invoke(a.id, a.arg)) picked(a);
    }
    Keys.onPressed: (e) => {
        if (e.key === Qt.Key_Tab) e.accepted = step(1, false);
        else if (e.key === Qt.Key_Backtab) e.accepted = step(-1, false);
        else if (e.key === Qt.Key_Right) e.accepted = step(1, true);
        else if (e.key === Qt.Key_Left) e.accepted = step(-1, true);
        else if (e.key === Qt.Key_Return || e.key === Qt.Key_Enter || e.key === Qt.Key_Space) e.accepted = activate();
        else return;
        if (e.accepted) used();
    }

    // The disc's angle, kept unwrapped so it always turns the short way.
    property real angle: 0
    readonly property real wanted: V.sectorDeg(at, shown.length)
    property bool placed: false
    onWantedChanged: turn()
    Component.onCompleted: { turn(); placed = true; }
    function turn() {
        turning.stop();
        const to = V.turnTo(angle, wanted);
        if (still || !placed || !tk) { angle = to; return; }
        turning.to = to;
        turning.start();
    }
    NumberAnimation {
        id: turning
        target: root
        property: "angle"
        duration: root.tk ? root.tk.motion.expandMs : 0
        easing.type: Easing.OutCubic   // token-lint: allow (a disc coming to rest)
    }

    onColChanged: { ring.requestPaint(); disc.requestPaint(); }
    onShownChanged: { ring.requestPaint(); disc.requestPaint(); }
    onAtChanged: { ring.requestPaint(); disc.requestPaint(); }
    onOnChanged: { ring.requestPaint(); disc.requestPaint(); }

    Rectangle {
        anchors.fill: parent
        readonly property bool ringed: root.activeFocus && root.selected === ""
        color: root.col ? root.col.ground : "transparent"
        border.width: !root.tk ? 1 : ringed ? root.tk.space.panel.focusRing : root.tk.border.hairline
        border.color: !root.col ? "transparent" : ringed ? root.col.accent : root.col.line
        radius: root.tk ? root.tk.radius.small : 0
    }
    Item {
        id: plate
        width: root.plateSize
        height: root.plateSize

        Canvas {
            id: ring
            anchors.fill: parent
            onPaint: if (root.col) V.paintRing(getContext("2d"), width, root.col, root.shown.length, root.device && root.on ? root.at : -1)
        }
        Canvas {
            id: disc
            anchors.fill: parent
            smooth: true
            rotation: root.angle
            onPaint: if (root.col) V.paintDisc(getContext("2d"), width, root.col, root.linked, root.device ? root.device.battery : null)
        }

        Repeater {
            model: root.shown
            Column {
                id: sector
                required property var modelData
                required property int index
                readonly property var spot: V.labelAt(index, root.shown.length, root.plateSize, implicitHeight)
                readonly property bool chosen: index === root.at && root.on   // the sunk sector
                x: spot.x - width / 2   // token-lint: allow (centred)
                y: spot.y - height / 2   // token-lint: allow (centred)
                width: spot.width
                spacing: root.tk ? root.tk.border.bar : 0
                Rectangle {
                    anchors.horizontalCenter: parent.horizontalCenter
                    width: root.tk ? root.tk.space.row.dot : 0
                    height: width
                    radius: width
                    color: root.col && sector.modelData.connected ? root.col.ok : "transparent"
                    border.width: root.tk ? root.tk.border.row : 0
                    border.color: !root.col ? "transparent" : sector.modelData.connected ? root.col.ok : root.col.inkGhost
                }
                BText {
                    width: parent.width
                    horizontalAlignment: Text.AlignHCenter
                    elide: Text.ElideRight
                    textFormat: Text.PlainText
                    role: "mono"; size: root.large ? "code" : "rail"; weight: "bold"
                    color: !root.col ? "transparent" : sector.chosen ? root.col.wellInk : root.col.inkMuted
                    text: (sector.modelData.name ?? "").toUpperCase()
                }
            }
        }

        // The window's reading, upright wherever the disc has turned.
        Column {
            readonly property real a: root.angle * Math.PI / 180   // token-lint: allow (degrees to radians)
            x: plate.width / 2 - Math.sin(a) * root.r.winAt - width / 2   // token-lint: allow (centred on the window)
            y: plate.height / 2 + Math.cos(a) * root.r.winAt - height / 2   // token-lint: allow (centred on the window)
            BText {
                anchors.horizontalCenter: parent.horizontalCenter
                role: "mono"; size: root.large ? "panelTitle" : "code"; weight: "bold"
                color: !root.col ? "transparent" : root.linked ? root.col.wellInk : root.col.inkGhost
                text: root.device && typeof root.device.battery === "number" ? `${root.device.battery}%` : root.moving ? "…" : root.linked ? "ᛒ" : "—"
            }
        }

        Rectangle {
            anchors.centerIn: parent
            readonly property string hitRole: "volvelle:disc"
            width: root.r.rivet + root.r.rivet
            height: width
            radius: width
            color: root.col ? root.col.well : "transparent"
            border.width: root.tk ? root.tk.border.plate : 0
            border.color: !root.col ? "transparent" : root.selected !== "" ? root.col.accent : root.on ? root.col.info : root.col.inkGhost
            BText {
                anchors.centerIn: parent
                role: "mono"; size: root.large ? "clockStacked" : "rowValue"; weight: "bold"
                color: !root.col ? "transparent" : root.on ? root.col.info : root.col.inkGhost
                text: "ᛒ"
            }
        }

        MouseArea {
            anchors.fill: parent
            cursorShape: Qt.PointingHandCursor
            onClicked: (m) => {
                const hit = V.sectorAt(m.x, m.y, root.shown.length, root.plateSize);
                if (hit === "disc" && root.idle) root.run(root.idle);
                else if (hit === "disc" || hit === root.at) {
                    if (!root.device) return;
                    root.selected = root.device.address;
                    root.pick(root.device);
                } else if (hit >= 0) root.selected = root.shown[hit].address;
            }
        }
    }
    BText {
        id: caption
        anchors { horizontalCenter: parent.horizontalCenter; top: plate.bottom }
        width: Math.min(implicitWidth, root.plateSize - (root.tk ? root.tk.space.panel.listPadX + root.tk.space.panel.listPadX : 0))
        elide: Text.ElideMiddle
        textFormat: Text.PlainText
        role: "mono"; size: root.large ? "panelBody" : "code"; weight: "bold"
        color: !root.col ? "transparent" : root.linked ? root.col.ink : root.col.inkMuted
        text: !root.on ? (root.detail.adapterState === "Blocked" ? "BLOCKED" : root.detail.adapterState === "Enabling" ? "TURNING ON…" : "BLUETOOTH IS OFF")
            : !root.device ? "NOTHING PAIRED YET" : `${root.device.name} · ${root.moving ? root.device.state.toUpperCase() + "…" : root.linked ? "CONNECTED" : "PAIRED"}`
    }
}
