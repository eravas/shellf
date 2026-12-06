import QtQuick

// A level slider's behaviour for any contract with a `set` action (volume, microphone,
// brightness), Stage 10c. No look: a skin puts its track and handle inside and binds them to
// `fraction` (0..1, where the handle sits) and `pressed`.
//   click: jump to that position      drag: follow the pointer
//   wheel, Up/Down: the contract's up/down roles (its normal step)
//   Left/Right: 1 % finer steps through `set`      Home/End: the range ends (detail.setMin/Max)
// Every change is `contract.invoke("set", {percent})` with an integer; the model coalesces.
// It keeps no copy of the level: `fraction` follows detail.percent, so an outside change
// moves it, and a drag shows where the level actually is.
// Horizontal: x across the width, less `inset` at each end (where the look's track starts and
// ends), is setMin..setMax, so a press lands where the handle would be drawn.
Item {
    id: root
    required property var contract
    readonly property var setAct: contract ? ((contract.actions ?? []).find(a => a.id === "set" && a.role === "set") ?? null) : null
    readonly property bool usable: setAct !== null && setAct.enabled
    readonly property int lo: contract && contract.detail ? (contract.detail.setMin ?? 0) : 0
    readonly property int hi: contract && contract.detail ? (contract.detail.setMax ?? 100) : 100
    readonly property real level: contract && contract.detail ? (contract.detail.percent ?? lo) : lo
    readonly property real fraction: hi > lo ? Math.max(0, Math.min(1, (level - lo) / (hi - lo))) : 0
    readonly property bool pressed: mouse.pressed
    property real inset: 0
    property int lastSent: -999

    activeFocusOnTab: usable
    enabled: usable

    function setTo(p) {
        const v = Math.max(lo, Math.min(hi, Math.round(p)));
        if (!usable) return;
        lastSent = v;
        contract.invoke("set", { percent: v });
    }
    function atX(x) { return lo + (hi - lo) * Math.max(0, Math.min(1, (x - inset) / Math.max(1, width - 2 * inset))); }
    function role(r) {
        if (!contract) return;
        const a = (contract.actions ?? []).find(x => x.role === r && x.enabled);
        if (a) contract.invoke(a.id, a.arg);
    }

    Keys.onPressed: (e) => {
        if (e.key === Qt.Key_Left) setTo(Math.round(level) - 1);
        else if (e.key === Qt.Key_Right) setTo(Math.round(level) + 1);
        else if (e.key === Qt.Key_Home) setTo(lo);
        else if (e.key === Qt.Key_End) setTo(hi);
        else if (e.key === Qt.Key_Up) role("up");
        else if (e.key === Qt.Key_Down) role("down");
        else return;
        e.accepted = true;
    }

    MouseArea {
        id: mouse
        anchors.fill: parent
        property real notches: 0   // touchpads send small deltas; one step per 120
        onPressed: (m) => { root.forceActiveFocus(); root.lastSent = -999; root.setTo(root.atX(m.x)); }
        onPositionChanged: (m) => {
            if (!pressed) return;
            const v = Math.max(root.lo, Math.min(root.hi, Math.round(root.atX(m.x))));
            if (v !== root.lastSent) root.setTo(v);
        }
        onReleased: root.lastSent = -999
        onWheel: (w) => {
            notches += w.angleDelta.y;
            while (Math.abs(notches) >= 120) {
                root.role(notches > 0 ? "up" : "down");
                notches -= Math.sign(notches) * 120;
            }
        }
    }
}
