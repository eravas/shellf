pragma ComponentBehavior: Bound

import QtQuick
import "quadrant.mjs" as Q

// The Codex's Sound plate: a quadrant with two scales (quadrant.mjs), the limb for sound and an inner
// arc for the microphone, and an arm on each. Drag an arm, or click or scroll on its scale. The words
// on the facing page (ProsePage.qml) do the same from the keyboard.
Item {
    id: root
    property var contracts: null   // by name
    property real plateSize: 0
    readonly property var tk: Tokens.ok ? Tokens.t : null
    readonly property var col: tk ? tk.color : null
    readonly property var sp: tk ? tk.space.quadrant ?? null : null
    readonly property var r: Q.radii(plateSize)
    implicitWidth: plateSize
    implicitHeight: plateSize

    function known(c) { return !!c && typeof (c.detail ?? {}).percent === "number"; }
    function step(band, up) {
        const c = contracts ? contracts[band] : null;
        const a = c ? (c.actions ?? []).find(x => x.role === (up ? "up" : "down") && x.enabled) : null;
        if (a) c.invoke(a.id, a.arg);
    }

    onColChanged: scale.requestPaint()
    Rectangle {
        anchors.fill: parent
        color: root.col ? root.col.ground : "transparent"
        border.width: root.tk ? root.tk.border.hairline : 0
        border.color: root.col ? root.col.line : "transparent"
        radius: root.tk ? root.tk.radius.small : 0
    }
    Canvas {
        id: scale
        anchors.fill: parent
        onPaint: if (root.col) Q.paintScale(getContext("2d"), width, root.col)
    }
    Repeater {
        model: 6   // token-lint: allow (0 to 100 by twenties)
        BText {
            required property int index
            readonly property var at: Q.numberAt(index * 20, root.plateSize)   // token-lint: allow (by twenties)
            x: at.x - width / 2    // token-lint: allow (centred)
            y: at.y - height / 2   // token-lint: allow (centred)
            role: "mono"; size: "code"; weight: "medium"
            color: root.col ? root.col.inkMuted : "transparent"
            text: String(index * 20)   // token-lint: allow (by twenties)
        }
    }

    component Arm: Rectangle {
        property string band: ""
        readonly property var c: root.contracts ? root.contracts[band] ?? null : null
        readonly property bool muted: !!c && c.detail.muted === true
        visible: root.known(c)
        x: root.r.m
        y: root.plateSize - root.r.m - height / 2   // token-lint: allow (centred on the foot)
        height: root.sp ? root.sp.arm : 0
        radius: height
        transformOrigin: Item.Left
        rotation: visible ? Q.turn(c.detail.percent) : 0
        antialiasing: true
    }
    Arm { id: mic; band: "microphone"; width: root.r.inner; color: !root.col ? "transparent" : muted ? root.col.inkGhost : root.col.info }
    Arm { id: out; band: "volume"; width: root.r.limb; color: !root.col ? "transparent" : muted ? root.col.inkGhost : root.col.accent }
    Rectangle {   // the pivot
        x: root.r.m - width / 2   // token-lint: allow (centred)
        y: root.plateSize - root.r.m - height / 2   // token-lint: allow (centred)
        width: root.sp ? root.sp.pivot : 0
        height: width
        radius: width
        color: root.col ? root.col.well : "transparent"
        border.width: root.tk ? root.tk.border.plate : 0
        border.color: root.col ? root.col.frame : "transparent"
    }

    // What the arms say, in the corner the quarter circle leaves free.
    Column {
        anchors { right: parent.right; top: parent.top; margins: root.sp ? root.sp.pad : 0 }
        spacing: root.sp ? root.sp.gap : 0
        Repeater {
            model: [["volume", "SOUND"], ["microphone", "MICROPHONE"]]
            Column {
                id: reading
                required property var modelData
                readonly property var c: root.contracts ? root.contracts[modelData[0]] ?? null : null
                readonly property bool muted: !!c && c.detail.muted === true
                anchors.right: parent.right
                BText {
                    anchors.right: parent.right
                    role: "mono"; size: "code"; weight: "bold"
                    color: !root.col ? "transparent" : reading.muted ? root.col.inkGhost : reading.modelData[0] === "volume" ? root.col.accent : root.col.info
                    text: reading.modelData[1]
                }
                BText {
                    anchors.right: parent.right
                    role: "mono"; size: "panelTitle"; weight: "bold"
                    color: !root.col ? "transparent" : reading.muted ? root.col.inkGhost : root.col.ink
                    text: root.known(reading.c) ? `${Math.round(reading.c.detail.percent)}%` : reading.c ? reading.c.label : "—"
                    Strike { over: parent; visible: reading.muted }
                }
            }
        }
    }

    MouseArea {
        readonly property string hitRole: "quadrant"
        anchors.fill: parent
        hoverEnabled: true
        preventStealing: true
        property string held: ""      // the scale a drag began on
        property string over: ""
        cursorShape: (held || over) !== "" ? Qt.PointingHandCursor : Qt.ArrowCursor
        function set(m) {
            const c = held !== "" && root.contracts ? root.contracts[held] : null;
            const p = Q.percentAt(m.x, m.y, root.plateSize);
            if (root.known(c) && p !== Math.round(c.detail.percent)) c.invoke("set", { percent: p });
        }
        onPressed: (m) => { held = Q.bandAt(m.x, m.y, root.plateSize); set(m); }
        onPositionChanged: (m) => { over = Q.bandAt(m.x, m.y, root.plateSize); if (pressed) set(m); }
        onReleased: held = ""
        onCanceled: held = ""
        onWheel: (w) => { const b = Q.bandAt(w.x, w.y, root.plateSize); if (b !== "") root.step(b, w.angleDelta.y > 0); }
    }
}
