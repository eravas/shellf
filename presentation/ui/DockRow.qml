pragma ComponentBehavior: Bound

import QtQuick
import "signal.mjs" as Sig

// One system row (battery, volume, microphone, brightness, network, Bluetooth) rendered
// inside SystemTile.qml. Hover/wheel peeks horizontally in compact mode.
Item {
    id: root
    required property var contract
    property string tileId: ""
    property color parentFillColor: "transparent"
    property var bar: null
    property bool compact: false
    property string edge: "left"
    readonly property bool horizontal: edge === "top" || edge === "bottom"
    property bool expanded: false
    readonly property string name: contract.name
    readonly property bool isLevel: name === "volume" || name === "microphone" || name === "brightness"
    readonly property bool expandable: !isLevel
    readonly property bool expandedOverlay: !isLevel
    readonly property var host: root.bar
    readonly property var d: contract.detail ?? ({})
    readonly property string st: contract.state
    readonly property bool hidden: st === "absent" && !(name === "battery" && d.profileState === "ready" && (d.profiles ?? []).length > 0)
    readonly property real preferredLength: Tokens.ok ? Tokens.pick(horizontal ? Tokens.t.space.row.horizontalWidth : Tokens.t.space.row.height, compact) : 0
    implicitWidth: horizontal ? preferredLength : width
    implicitHeight: horizontal ? height : preferredLength
    visible: !hidden

    property bool peekActive: false
    property real peekProgress: 0
    readonly property bool peeking: !horizontal && isLevel && compact && (peekActive || peekProgress > 0)
    readonly property real expandedBarW: Tokens.ok ? Tokens.t.bar.expanded : root.width
    readonly property real peekWidth: peeking ? root.width + (expandedBarW - root.width) * peekProgress : 0
    readonly property bool rowCompact: !horizontal && root.compact && !root.peeking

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

    readonly property var tk: Tokens.ok ? Tokens.t : null
    readonly property var c: tk ? tk.color : null
    readonly property var sp: tk ? tk.space.row : null
    readonly property var w: tk ? tk.codes.words : ({})
    readonly property real pad: tk ? Tokens.pick(tk.space.barPad, compact) : 0
    readonly property real inset: tk ? Tokens.pick(tk.space.barPad, compact) + Math.ceil(tk.border.plate) : 0

    readonly property string look: st === "error" ? "error" : st === "unavailable" ? "unavailable"
        : d.muted === true ? "muted" : ["off", "radioOff", "blocked", "offline"].includes(st) ? "off" : "on"
    readonly property bool wifi: name === "network" && d.kind === "wifi" && typeof d.signal === "number"
    readonly property int steps: sp ? sp.signalSteps : 1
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
    readonly property color ink: !c ? "transparent" : look === "off" ? c.invertedInkMuted : look === "unavailable" ? c.rowUnavailableInk : c.invertedInk

    readonly property var expandFrom: root.horizontal
        ? ({ x: 0, y: root.pad, width: bg.width, height: Math.max(0, root.height - root.pad - root.pad) })
        : ({ x: root.pad, y: 0, width: root.width - root.pad - root.pad, height: bg.height })
    Press { visible: !root.isLevel; enabled: !root.isLevel && root.host !== null; host: root.host; contract: root.contract; tileId: root.tileId }

    SurfaceFill {
        id: bg
        readonly property real baseW: Math.max(0, root.width - (root.horizontal ? 0 : root.inset + root.inset))
        readonly property real targetW: Math.max(baseW, root.expandedBarW - root.inset - root.inset)
        readonly property real curW: root.peeking ? baseW + (targetW - baseW) * root.peekProgress : baseW
        x: root.horizontal ? 0 : (root.edge === "right" ? root.width - root.inset - curW : root.inset)
        y: root.horizontal ? root.inset : 0
        width: curW
        height: root.horizontal ? Math.max(0, root.height - root.inset - root.inset) : root.height
        borderWidth: root.peeking && root.tk ? root.tk.border.plate : 0
        borderColor: root.peeking ? fillColor : "transparent"
        radius: root.tk ? root.tk.radius.small : 0
        clip: true
        fillColor: !root.c ? "transparent" : root.look === "error" ? root.c.rowError : root.look === "unavailable" ? root.c.rowUnavailable
            : root.look === "muted" ? root.c.rowMuted : root.look === "off" ? root.c.invertedFillRecess
            : root.contract.level === "critical" ? root.c.rowCritical : root.contract.level === "warning" ? root.c.rowWarning
            : root.peeking ? (root.parentFillColor.a > 0 ? root.parentFillColor : root.c.invertedFill) : root.c.transparent
        pattern: !root.tk ? "none" : root.look === "muted" ? root.tk.decor.indicator.muted
            : root.look === "unavailable" ? root.tk.decor.indicator.unavailable : "none"
        patternColor: !root.c ? "transparent" : root.look === "unavailable" ? root.c.rowUnavailableInk : root.c.levelFill

        Rectangle {
            visible: !root.rowCompact && root.look === "on" && root.level >= 0
            anchors { left: parent.left; top: parent.top; bottom: parent.bottom }
            width: parent.width * Math.max(0, Math.min(root.level, 100)) / 100   // token-lint: allow (percent scale)
            color: root.c ? root.c.levelFill : "transparent"
            opacity: root.tk ? root.tk.fill.subtle : 0
        }
        Item {
            visible: root.tagLook !== "" || root.look === "muted"
            anchors { left: parent.left; top: parent.top; bottom: parent.bottom }
            width: root.tk ? Tokens.pick(root.tk.edge, root.rowCompact) : 0
            SurfaceFill {
                anchors.fill: parent
                topLeftRadius: bg.radius
                bottomLeftRadius: bg.radius
                fillColor: !root.c ? "transparent"
                    : root.look === "muted" ? root.c.rowMutedEdge
                    : root.tagLook === "error" || root.tagLook === "critical" ? root.c.critical
                    : root.tagLook === "warning" ? root.c.warning
                    : root.c.notice
                pattern: !root.tk ? "none"
                    : root.look === "muted" ? "none"
                    : root.tagLook === "error" ? root.tk.decor.indicator.error
                    : root.tagLook === "critical" ? root.tk.decor.indicator.critical
                    : root.tagLook === "warning" ? root.tk.decor.indicator.warning
                    : root.tk.decor.indicator.notice
                patternColor: !root.c ? "transparent"
                    : root.tagLook === "error" || root.tagLook === "critical" ? root.c.criticalInk
                    : root.tagLook === "warning" ? root.c.warningInk
                    : root.c.noticeInk
            }
            Rectangle {
                anchors { right: parent.right; top: parent.top; bottom: parent.bottom }
                width: root.tk ? root.tk.border.row : 0
                color: root.c ? root.c.edgeLine : "transparent"
            }
        }

        Icon {
            id: ic
            name: root.icon
            fill: root.name === "battery" ? "batteryFill" : ""
            ink: root.ink
            x: root.rowCompact ? (parent.width - width) / 2 : root.horizontal && root.compact ? (root.sp ? Tokens.pick(root.sp.padRight, true) : 0) : (root.sp ? Tokens.pick(root.sp.padLeft, root.rowCompact) : 0)   // token-lint: allow (centred)
            y: root.rowCompact ? (parent.height - height - val.height - (root.sp ? root.sp.gap : 0)) / 2 : (parent.height - height) / 2   // token-lint: allow (centred)
        }
        Rectangle {
            id: val
            readonly property bool tagged: root.tagLook !== ""
            readonly property real px: tagged && root.sp ? root.sp.tagPadX : 0
            readonly property real py: tagged && root.sp ? root.sp.tagPadY : 0
            width: (root.dots ? dotRow.implicitWidth : txt.implicitWidth) + px + px
            height: (root.dots ? dotRow.implicitHeight : txt.implicitHeight) + py + py
            x: root.rowCompact ? (parent.width - width) / 2 : parent.width - width - (root.sp ? Tokens.pick(root.sp.padRight, root.horizontal && root.compact ? true : root.rowCompact) : 0)   // token-lint: allow (centred)
            y: root.rowCompact ? ic.y + ic.height + (root.sp ? root.sp.gap : 0) : (parent.height - height) / 2   // token-lint: allow (centred)
            radius: root.tk ? root.tk.radius.small : 0
            color: !root.c || !tagged ? (root.c ? root.c.transparent : "transparent")
                : root.tagLook === "notice" ? root.c.notice : root.tagLook === "warning" ? root.c.warning
                : root.tagLook === "critical" ? root.c.critical : root.tagLook === "error" ? root.c.error : root.c.muted
            border.width: tagged && (root.tagLook === "critical" || root.tagLook === "muted") && root.tk ? root.tk.border.tag : 0
            border.color: !root.c ? "transparent" : root.tagLook === "critical" ? root.c.criticalBorder : root.c.mutedBorder
            Row {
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
                        radius: root.tk ? root.tk.radius.small : 0
                        color: !root.c ? "transparent" : index < root.signal ? root.ink : root.c.invertedInkMuted
                    }
                }
            }
            BText {
                id: txt
                visible: !root.dots
                anchors.centerIn: parent
                readonly property bool word: root.look !== "on"
                role: word ? "mono" : "ui"
                size: word ? "rowState" : (root.rowCompact || (root.horizontal && root.compact)) ? "rowValueCompact" : "rowValue"
                spacing: word ? "" : "rowValue"
                color: !root.c ? "transparent" : root.tagLook === "notice" ? root.c.noticeInk : root.tagLook === "warning" ? root.c.warningInk
                    : root.tagLook === "critical" ? root.c.criticalInk : root.tagLook === "error" ? root.c.errorInk
                    : root.tagLook === "muted" ? root.c.mutedInk : root.ink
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
                if (!root.horizontal && root.compact) root.startPeek();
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
