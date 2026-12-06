pragma ComponentBehavior: Bound

import QtQuick
import "signal.mjs" as Sig

// One dock row (CARGO 06 SYS): battery, volume, microphone, brightness, network, Bluetooth.
// Drawn inside the dock monolith (GroupFrame.qml draws the plate, strip and dividers).
// The icon, then the value; in compact the icon over the value. States, all explicit:
//   level notice/warning/critical: the patterned 6 px edge (5 compact) and a coloured value tag
//   muted: the full-row slash, a boxed MUTE        off: recessed, OFF
//   unavailable: dashed, N/A                        error: the checker edge, ERR tag
// At 96 px a subtle fill behind icon and value, proportional to the level (changes.md §6).
Item {
    id: root
    required property var contract
    property var bar: null
    property var barWindow: null
    property var skin: null
    property bool compact: false
    property string edge: "left"
    // Host → view: this row is the open module. View → host: it transforms into its expanded
    // form, starting at the row (expandFrom); the level rows' expanded form is their control
    // (LevelControl in Popover.qml), the others' their details.
    property bool expanded: false
    readonly property string name: contract.name
    readonly property bool isLevel: name === "volume" || name === "microphone" || name === "brightness"
    readonly property bool expandable: !isLevel
    readonly property bool expandedOverlay: !isLevel
    readonly property var host: root.bar ?? root.barWindow
    readonly property var d: contract.detail ?? ({})
    readonly property string st: contract.state
    readonly property bool hidden: st === "absent" && !(name === "battery" && d.profileState === "ready" && (d.profiles ?? []).length > 0)
    readonly property real preferredLength: Tokens.ok ? Tokens.pick(Tokens.t.space.row.height, compact) : 0
    implicitHeight: preferredLength
    visible: !hidden

    property bool peekActive: false
    property real peekProgress: 0
    readonly property bool peeking: isLevel && compact && (peekActive || peekProgress > 0)
    readonly property real expandedBarW: Tokens.ok ? Tokens.t.bar.expanded : root.width
    readonly property real peekWidth: peeking ? root.width + (expandedBarW - root.width) * peekProgress : 0
    readonly property bool rowCompact: root.compact && !root.peeking

    onPeekWidthChanged: if (host && host.setPeek) host.setPeek(root.name, peekWidth)
    onCompactChanged: if (!compact) endPeek(true)
    onVisibleChanged: if (!visible) endPeek(true)
    Component.onDestruction: if (host && host.setPeek) host.setPeek(root.name, 0)

    function startPeek() {
        if (!isLevel || !compact) return;
        peekActive = true;
        peekHold.restart();
        peekAnim.go(1);
    }
    function endPeek(instant) {
        peekHold.stop();
        peekActive = false;
        if (instant) {
            peekAnim.stop();
            peekProgress = 0;
        } else {
            peekAnim.go(0);
        }
    }

    Timer {
        id: peekHold
        interval: Tokens.ok ? Tokens.t.motion.peek.holdMs : 0
        onTriggered: root.endPeek(false)
    }
    NumberAnimation {
        id: peekAnim
        target: root
        property: "peekProgress"
        function go(targetVal) {
            stop();
            const pk = Tokens.ok ? Tokens.t.motion.peek : null;
            const motion = root.host && root.host.barState ? root.host.barState.motion : "full";
            if (!pk || motion === "none" || pk.ms <= 0) {
                root.peekProgress = targetVal;
                return;
            }
            duration = pk.ms;
            from = root.peekProgress;
            to = targetVal;
            if (Array.isArray(pk.curve)) {
                easing.type = Easing.BezierSpline;   // token-lint: allow (BezierSpline wrapper for token curve)
                easing.bezierCurve = pk.curve.concat([1, 1]);
            }
            start();
        }
    }

    readonly property var c: Tokens.ok ? Tokens.t.color : null
    readonly property var sp: Tokens.ok ? Tokens.t.space.row : null
    readonly property var w: Tokens.ok ? Tokens.t.codes.words : ({})
    readonly property real pad: Tokens.ok ? Tokens.pick(Tokens.t.space.barPad, compact) : 0
    readonly property real inset: Tokens.ok ? Tokens.pick(Tokens.t.space.barPad, compact) + Tokens.t.border.plate : 0

    readonly property string look: st === "error" ? "error" : st === "unavailable" ? "unavailable"
        : d.muted === true ? "muted" : ["off", "radioOff", "blocked", "offline"].includes(st) ? "off" : "on"
    // Wi-Fi: the signal in steps only (the owner's rule): four dots and the fill in quarters,
    // with hysteresis, so the row changes only when a step clearly does; the percentage is in
    // the expanded panel.
    readonly property bool wifi: name === "network" && d.kind === "wifi" && typeof d.signal === "number"
    readonly property int steps: sp ? sp.signalSteps : 1
    // The shown step (presentation state): it moves only when the signal is past an edge by
    // row.signalMargin (Sig.stepped), so a signal hovering on an edge repaints nothing.
    // Updated when the contract's detail changes (not a binding: it reads its own last value).
    property int shownSignal: -1
    function restep() { shownSignal = wifi ? Sig.stepped(d.signal, steps, shownSignal, sp ? sp.signalMargin : 0) : 0; }
    onDChanged: restep()
    Component.onCompleted: restep()
    readonly property int signal: Math.max(0, shownSignal)
    readonly property bool dots: wifi && look === "on"
    readonly property real level: typeof d.percent === "number" ? d.percent : wifi ? signal * 100 / steps : -1   // token-lint: allow (steps to percent)
    readonly property string value: {
        if (look === "error") return w.error;
        if (look === "unavailable") return w.unavailable;
        if (look === "muted") return w.muted;
        if (look === "off") return w.off;
        if (name === "network") return wifi ? "" : d.kind === "wired" ? w.wired : contract.label;
        if (name === "bluetooth") return st === "connected" ? String((d.devices ?? []).filter(x => x.connected).length) : w.on;
        if (name === "battery" && st === "absent") return d.profile ? String(d.profile).toUpperCase().slice(0, 4) : contract.label;   // token-lint: allow (short profile tag)
        return root.level >= 0 ? `${Math.round(root.level)}${w.percent}` : contract.label;
    }
    readonly property string icon: name === "volume" ? (look === "muted" ? "volumeMuted" : "volume")
        : name === "microphone" ? (look === "muted" ? "microphoneMuted" : "microphone")
        : name === "network" && d.kind === "wired" ? "networkWired" : name
    readonly property string tagLook: look === "error" ? "error" : look === "muted" ? "muted"
        : look === "on" && contract.level !== "normal" ? contract.level : ""
    readonly property color ink: !c ? "transparent" : look === "off" ? c.dockOffInk : look === "unavailable" ? c.rowUnavailableInk : c.dockInk

    readonly property var expandFrom: ({ x: root.pad, y: bg.y, width: root.width - root.pad - root.pad, height: bg.height })
    Press { visible: !root.isLevel; enabled: !root.isLevel && root.host !== null; host: root.host; contract: root.contract }
    Rectangle {
        id: bg
        readonly property real topGap: Tokens.ok ? Tokens.t.border.divider : 0
        readonly property real baseW: Math.max(0, root.width - root.inset - root.inset)
        readonly property real targetW: Math.max(baseW, root.expandedBarW - root.inset - root.inset)
        readonly property real curW: root.peeking ? baseW + (targetW - baseW) * root.peekProgress : baseW
        x: root.edge === "right" ? root.width - root.inset - curW : root.inset
        y: topGap
        width: curW
        height: Math.max(0, root.height - topGap)
        border.width: root.peeking && Tokens.ok ? Tokens.t.border.plate : 0
        border.color: root.peeking && root.c ? root.c.plateBorder : "transparent"
        radius: Tokens.ok ? Tokens.t.radius.small : 0
        clip: true
        color: !root.c ? "transparent" : root.look === "error" ? root.c.rowError : root.look === "unavailable" ? root.c.rowUnavailable
            : root.look === "muted" ? root.c.rowMuted : root.look === "off" ? root.c.dockOff
            : root.contract.level === "critical" ? root.c.rowCritical : root.contract.level === "warning" ? root.c.rowWarning : root.c.dockRow

        Rectangle {   // the level fill, non-compact (or peeking) only
            visible: !root.rowCompact && root.look === "on" && root.level >= 0
            anchors { left: parent.left; top: parent.top; bottom: parent.bottom }
            width: parent.width * Math.max(0, Math.min(root.level, 100)) / 100   // token-lint: allow (percent scale)
            color: root.c ? root.c.levelFill : "transparent"
            opacity: Tokens.ok ? Tokens.t.fill.subtle : 0
        }
        RoundTile { visible: root.look === "muted"; anchors.fill: parent; kind: "fill"; pattern: "muted"; radius: "small" }
        RoundTile { visible: root.look === "unavailable"; anchors.fill: parent; kind: "dash"; pattern: "unavailableDash"; radius: "small" }
        Item {   // the level edge
            visible: root.tagLook !== "" || root.look === "muted"
            anchors { left: parent.left; top: parent.top; bottom: parent.bottom }
            width: Tokens.ok ? Tokens.pick(Tokens.t.edge, root.rowCompact) : 0
            RoundTile {
                visible: root.look !== "muted"
                anchors { left: parent.left; top: parent.top; bottom: parent.bottom }
                pattern: root.tagLook === "muted" ? "" : root.tagLook
                radius: "small"
                compact: root.rowCompact
            }
            Rectangle {   // muted: a plain edge, its left corners the row's
                visible: root.look === "muted"
                anchors.fill: parent
                topLeftRadius: Tokens.ok ? Tokens.t.radius.small : 0
                bottomLeftRadius: topLeftRadius
                color: root.c ? root.c.rowMutedEdge : "transparent"
            }
            Rectangle {
                anchors { right: parent.right; top: parent.top; bottom: parent.bottom }
                width: Tokens.ok ? Tokens.t.border.row : 0
                color: root.c ? root.c.edgeLine : "transparent"
            }
        }

        Icon {
            id: ic
            name: root.icon
            fill: root.name === "battery" ? "batteryFill" : ""
            ink: root.ink
            x: root.rowCompact ? (parent.width - width) / 2 : (root.sp ? Tokens.pick(root.sp.padLeft, root.rowCompact) : 0)   // token-lint: allow (centred)
            y: root.rowCompact ? (parent.height - height - val.height - (root.sp ? root.sp.gap : 0)) / 2 : (parent.height - height) / 2   // token-lint: allow (centred)
        }
        Rectangle {   // the value, in a tag when it carries a level or state
            id: val
            readonly property bool tagged: root.tagLook !== ""
            readonly property real px: tagged && root.sp ? root.sp.tagPadX : 0
            readonly property real py: tagged && root.sp ? root.sp.tagPadY : 0
            width: (root.dots ? dotRow.implicitWidth : txt.implicitWidth) + px + px
            height: (root.dots ? dotRow.implicitHeight : txt.implicitHeight) + py + py
            x: root.rowCompact ? (parent.width - width) / 2 : parent.width - width - (root.sp ? Tokens.pick(root.sp.padRight, root.rowCompact) : 0)   // token-lint: allow (centred)
            y: root.rowCompact ? ic.y + ic.height + (root.sp ? root.sp.gap : 0) : (parent.height - height) / 2   // token-lint: allow (centred)
            radius: Tokens.ok ? Tokens.t.radius.small : 0
            color: !root.c || !tagged ? (root.c ? root.c.transparent : "transparent")
                : root.tagLook === "notice" ? root.c.notice : root.tagLook === "warning" ? root.c.warning
                : root.tagLook === "critical" ? root.c.critical : root.tagLook === "error" ? root.c.errorTag : root.c.mutedTag
            border.width: tagged && (root.tagLook === "critical" || root.tagLook === "muted") && Tokens.ok ? Tokens.t.border.tag : 0
            border.color: !root.c ? "transparent" : root.tagLook === "critical" ? root.c.criticalBorder : root.c.mutedTagBorder
            Row {   // Wi-Fi: the signal's steps, filled from the left
                id: dotRow
                visible: root.dots
                anchors.centerIn: parent
                spacing: root.sp ? root.sp.dotGap : 0
                Repeater {
                    model: root.dots ? root.steps : 0
                    Rectangle {
                        required property int index
                        width: root.sp ? root.sp.dot : 0
                        height: width
                        radius: Tokens.ok ? Tokens.t.radius.small : 0
                        color: !root.c ? "transparent" : index < root.signal ? root.ink : root.c.dockOffInk
                    }
                }
            }
            BText {
                id: txt
                visible: !root.dots
                anchors.centerIn: parent
                readonly property bool word: root.look !== "on"
                role: word ? "mono" : "ui"
                size: word ? "rowState" : root.rowCompact ? "rowValueCompact" : "rowValue"
                spacing: word ? "" : "rowValue"
                color: !root.c ? "transparent" : root.tagLook === "notice" ? root.c.noticeInk : root.tagLook === "warning" ? root.c.warningInk
                    : root.tagLook === "critical" ? root.c.criticalInk : root.tagLook === "error" ? root.c.errorTagInk
                    : root.tagLook === "muted" ? root.c.mutedTagInk : root.ink
                text: root.value
            }
        }
        MouseArea {
            id: levelMouse
            anchors.fill: parent
            visible: root.isLevel
            enabled: root.isLevel && root.host !== null
            hoverEnabled: true
            acceptedButtons: Qt.LeftButton | Qt.RightButton
            cursorShape: root.name === "brightness" ? Qt.ArrowCursor : Qt.PointingHandCursor
            property real notches: 0
            onContainsMouseChanged: if (!containsMouse && root.peekActive) root.endPeek(false)
            onClicked: (m) => {
                if (root.name === "brightness") return;
                const actions = root.contract.actions ?? [];
                if (m.button === Qt.LeftButton) {
                    const a = actions.find(x => x.role === "primary" && x.enabled);
                    if (a) root.contract.invoke(a.id, a.arg);
                } else if (m.button === Qt.RightButton) {
                    const a = actions.find(x => x.id === "openMixer" && x.enabled);
                    if (a) root.contract.invoke(a.id, a.arg);
                }
            }
            onWheel: (w) => {
                w.accepted = true;
                if (root.compact) root.startPeek();
                notches += w.angleDelta.y;
                while (Math.abs(notches) >= 120) {   // token-lint: allow (Qt wheel notch units)
                    const dir = notches > 0 ? "up" : "down";
                    notches -= Math.sign(notches) * 120;   // token-lint: allow (Qt wheel notch units)
                    const a = (root.contract.actions ?? []).find(x => x.role === dir && x.enabled);
                    if (a) root.contract.invoke(a.id, a.arg);
                }
            }
        }
    }
}
