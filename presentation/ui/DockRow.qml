pragma ComponentBehavior: Bound

import QtQuick
import "signal.mjs" as Sig

// One system row (battery, volume, microphone, brightness, network, Bluetooth) rendered
// inside SystemTile.qml. Continuous meters (BAT/VOL/MIC/BRI) use 3-letter mono codes with a
// resting 5-tick mini-gauge and expand inline along the bar's primary axis into an arrowless
// 15-tick extended gauge inside a recessed well on hover/scroll.
Item {
    id: root
    required property var contract
    property string tileId: ""
    property color parentFillColor: "transparent"
    property var bar: null
    property var systemTile: null
    property bool compact: false
    property string edge: "left"
    readonly property bool horizontal: edge === "top" || edge === "bottom"
    property bool expanded: false
    readonly property string name: contract.name
    readonly property bool isLevel: name === "volume" || name === "microphone" || name === "brightness"
    readonly property bool isTextCode: name === "battery" || isLevel
    readonly property bool isMeter: name === "battery" || name === "volume" || name === "brightness"
    readonly property bool expandable: !isLevel
    readonly property bool expandedOverlay: !isLevel
    readonly property var host: root.bar
    readonly property var d: contract.detail ?? ({})
    readonly property string st: contract.state
    readonly property bool hidden: st === "absent" && !(name === "battery" && d.profileState === "ready" && (d.profiles ?? []).length > 0)
    // At rest a row is as long as what it shows. Horizontal: padding, code or icon, then the gauge
    // or value right beside it. Vertical: the row height, or the single-line one when a compact row
    // has nothing under its code or icon. None of it may depend on the inline gauge or on width.
    readonly property bool restGauge: isMeter && look === "on" && level >= 0
    readonly property bool solo: look === "muted" || (!restGauge && !dots && value === "")   // only the code or icon
    readonly property real leadLength: isTextCode ? codeRow.implicitWidth : ic.width
    readonly property real restValueLength: solo ? 0 : restGauge ? miniTicks * (sp.miniTickW + sp.miniTickGap) - sp.miniTickGap : val.width
    readonly property real padX: sp ? Tokens.pick(sp.horizontalPadX, compact) : 0
    readonly property real baseLength: !sp ? 0
        : horizontal ? Math.ceil(padX + leadLength + (solo ? 0 : sp.leadGap + restValueLength) + padX)
        : solo ? sp.height.expanded : Tokens.pick(sp.height, compact)
    // Reported after the change has settled: on an edge switch, re-laying the bar out halfway
    // through the tiles' own orientation change makes their size bindings loop.
    function reportRest() { if (systemTile) systemTile.setRestLength(root.name, baseLength); }
    onBaseLengthChanged: Qt.callLater(reportRest)
    readonly property real targetLength: Tokens.ok ? (horizontal ? Tokens.t.space.row.horizontalExpandedWidth : Tokens.t.space.row.verticalExpandedHeight) : baseLength
    readonly property real preferredLength: baseLength + inlineExtra
    implicitWidth: horizontal ? preferredLength : 0
    implicitHeight: horizontal ? 0 : preferredLength
    visible: !hidden

    // Axis-symmetric inline expansion for continuous level controls (volume, microphone, brightness).
    property bool inlineActive: false
    property real inlineProgress: 0
    readonly property bool inlineOpen: isLevel && (inlineActive || inlineProgress > 0)
    readonly property real inlineExtra: isLevel ? Math.max(0, targetLength - baseLength) * inlineProgress : 0
    readonly property real peekWidth: 0
    readonly property bool peeking: false
    readonly property bool rowCompact: !horizontal && root.compact && !root.inlineOpen

    onInlineExtraChanged: if (systemTile && systemTile.setInlineExtra) systemTile.setInlineExtra(root.name, inlineExtra)
    onVisibleChanged: if (!visible) endInline(true)
    Component.onDestruction: if (systemTile && systemTile.setInlineExtra) systemTile.setInlineExtra(root.name, 0)

    function startInline() {
        if (!isLevel) return;
        inlineActive = true;
        inlineHold.restart();
        inlineAnim.go(1);
    }
    function endInline(instant) {
        inlineHold.stop();
        inlineActive = false;
        if (instant) {
            inlineAnim.stop();
            inlineProgress = 0;
        } else {
            inlineAnim.go(0);
        }
    }

    Timer {
        id: inlineHold
        interval: Tokens.ok ? Tokens.t.motion.peek.holdMs : 0
        onTriggered: if (!levelMouse.containsMouse) root.endInline(false)
    }
    NumberAnimation {
        id: inlineAnim
        target: root
        property: "inlineProgress"
        function go(targetVal) {
            stop();
            const pk = Tokens.ok ? Tokens.t.motion.peek : null;
            const motion = root.host && root.host.barState ? root.host.barState.motion : "full";
            if (!pk || motion === "none" || pk.ms <= 0) {
                root.inlineProgress = targetVal;
                return;
            }
            duration = pk.ms;
            from = root.inlineProgress;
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
    readonly property bool isCharging: name === "battery" && (st === "charging" || d.onAC === true)
    readonly property bool wifi: name === "network" && d.kind === "wifi" && typeof d.signal === "number"
    readonly property int steps: sp ? sp.signalSteps : 1
    property int shownSignal: -1
    function restep() { shownSignal = wifi ? Sig.stepped(d.signal, steps, shownSignal, sp ? sp.signalMargin : 0) : 0; }
    onDChanged: restep()
    Component.onCompleted: {
        restep();
        reportRest();
    }
    readonly property int signal: Math.max(0, shownSignal)
    readonly property bool dots: wifi && look === "on"
    readonly property real level: typeof d.percent === "number" ? d.percent : wifi ? signal * 100 / steps : -1   // token-lint: allow (steps to percent)
    readonly property string codeText: tk && tk.codes.strip && tk.codes.strip[name] ? tk.codes.strip[name][1] : name.toUpperCase().slice(0, 3)   // token-lint: allow (3-char fallback code)
    readonly property string value: {
        if (look === "error") return w.error;
        if (look === "unavailable") return w.unavailable;
        if (look === "muted") return "";
        if (look === "off") return name === "bluetooth" ? "" : w.off;   // bluetooth: the icon says it
        if (name === "network") return wifi ? "" : d.kind === "wired" ? w.wired : contract.label;
        if (name === "bluetooth") return st === "connected" ? String((d.devices ?? []).filter(x => x.connected).length) : "";
        if (name === "battery" && st === "absent") return d.profile ? String(d.profile).toUpperCase().slice(0, 4) : contract.label;   // token-lint: allow (short profile tag)
        return root.level >= 0 ? `${Math.round(root.level)}${w.percent}` : contract.label;
    }
    readonly property string icon: name === "network"
        ? (look === "off" ? "networkOff" : d.kind === "wired" ? "networkWired" : "network")
        : name === "bluetooth" && look === "off" ? "bluetoothOff"
        : name
    readonly property string tagLook: look === "error" ? "error" : look === "muted" ? "muted"
        : look === "on" && contract.level !== "normal" ? contract.level : ""
    readonly property color ink: !c ? "transparent"
        : look === "muted" ? c.inkGhost
        : look === "off" || look === "unavailable" ? c.inkMuted
        : c.ink

    readonly property int miniTicks: sp ? sp.miniTicks : 0
    readonly property int miniLit: root.level >= 0 && miniTicks > 0 ? Math.round(Math.max(0, Math.min(root.level, 100)) * miniTicks / 100) : 0   // token-lint: allow (percent scale)
    readonly property int gaugeTicks: sp ? sp.gaugeTicks : 0
    readonly property int gaugeLit: root.level >= 0 && gaugeTicks > 0 ? Math.round(Math.max(0, Math.min(root.level, 100)) * gaugeTicks / 100) : 0   // token-lint: allow (percent scale)
    readonly property bool showMiniGauge: restGauge && !root.inlineOpen

    readonly property var expandFrom: root.horizontal
        ? ({ x: 0, y: root.pad, width: bg.width, height: Math.max(0, root.height - root.pad - root.pad) })
        : ({ x: root.pad, y: 0, width: root.width - root.pad - root.pad, height: bg.height })
    Press { visible: !root.isLevel; enabled: !root.isLevel && root.host !== null; host: root.host; contract: root.contract; tileId: root.tileId }

    SurfaceFill {
        id: bg
        x: root.horizontal ? 0 : root.inset
        y: root.horizontal ? root.inset : 0
        width: Math.max(0, root.width - (root.horizontal ? 0 : root.inset + root.inset))
        height: root.horizontal ? Math.max(0, root.height - root.inset - root.inset) : root.height
        radius: root.tk ? root.tk.radius.small : 0
        clip: true
        fillColor: !root.c ? "transparent"
            : root.inlineOpen ? root.c.well
            : root.look === "error" || root.contract.level === "critical" ? Tokens.alpha(root.c.critical, "tint")
            : root.look === "unavailable" || root.look === "off" ? root.c.recess
            : root.look === "muted" ? Tokens.alpha(root.c.ink, "hover")
            : root.contract.level === "warning" ? Tokens.alpha(root.c.accent, "tint")
            : root.c.transparent
        pattern: !root.tk || root.inlineOpen ? "none"
            : root.look === "muted" ? "dots"
            : root.look === "unavailable" ? root.tk.decor.indicator.unavailable : "none"
        patternColor: !root.c ? "transparent"
            : root.look === "muted" ? Tokens.alpha(root.c.ink, "dither")
            : root.look === "unavailable" ? root.c.inkMuted : root.c.ink

        // Left state indicator bar when not in inline expanded well.
        Item {
            visible: !root.inlineOpen && (root.tagLook !== "" && root.look !== "muted")
            anchors { left: parent.left; top: parent.top; bottom: parent.bottom }
            width: root.tk ? Tokens.pick(root.tk.edge, root.rowCompact) : 0
            SurfaceFill {
                anchors.fill: parent
                topLeftRadius: bg.radius
                bottomLeftRadius: bg.radius
                fillColor: !root.c ? "transparent"
                    : root.tagLook === "error" || root.tagLook === "critical" ? root.c.critical
                    : root.tagLook === "warning" ? root.c.accent
                    : Tokens.mark(root.contract)
                pattern: !root.tk ? "none"
                    : root.tagLook === "error" ? root.tk.decor.indicator.error
                    : root.tagLook === "critical" ? root.tk.decor.indicator.critical
                    : root.tagLook === "warning" ? root.tk.decor.indicator.warning
                    : root.tk.decor.indicator.notice
                patternColor: !root.c ? "transparent"
                    : root.tagLook === "error" || root.tagLook === "critical" ? root.c.criticalInk
                    : root.tagLook === "warning" ? root.c.accentInk
                    : Tokens.markInk(root.contract)
            }
            Rectangle {
                anchors { right: parent.right; top: parent.top; bottom: parent.bottom }
                width: root.tk ? root.tk.border.row : 0
                color: root.c ? root.c.frame : "transparent"
            }
        }

        // Resting state: 3-letter mono code (BAT/VOL/MIC/BRI) or Icon (Air/Earth/Bluetooth) + mini-gauge / value.
        Item {
            id: restingView
            anchors.fill: parent
            visible: !root.inlineOpen

            // Left / Top lead: 3-letter mono code (with charging ember dot or muted strikethrough) OR vector icon.
            Item {
                id: lead
                width: root.isTextCode ? codeRow.implicitWidth : ic.width
                height: root.isTextCode ? codeRow.implicitHeight : ic.height
                x: root.horizontal ? root.padX : (root.rowCompact || root.solo) ? (parent.width - width) / 2 : (root.sp ? Tokens.pick(root.sp.padLeft, root.rowCompact) : 0)   // token-lint: allow (centred)
                y: (root.rowCompact && !root.solo) ? (parent.height - height - valArea.height - (root.sp ? root.sp.gap : 0)) / 2 : (parent.height - height) / 2   // token-lint: allow (centred)

                Row {
                    id: codeRow
                    visible: root.isTextCode
                    spacing: root.sp ? root.sp.dotGap : 0
                    BText {
                        id: codeLabel
                        role: "mono"; size: "rowState"; weight: "bold"
                        opacity: root.look === "muted" && root.tk ? root.tk.opacity.muted : 1
                        color: root.ink
                        text: root.codeText
                    }
                    Rectangle {
                        visible: root.isCharging
                        anchors.verticalCenter: parent.verticalCenter
                        width: root.sp ? root.sp.chargeDot : 0
                        height: width
                        radius: width
                        color: root.c ? root.c.accent : "transparent"
                    }
                }
                Strike { over: codeLabel; visible: root.isTextCode && root.look === "muted" }
                Icon {
                    id: ic
                    visible: !root.isTextCode
                    name: root.icon
                    ink: root.ink
                }
            }

            // Right / Bottom readout: 5-tick mini-gauge (for continuous meters) or signal dots / text tag.
            Item {
                id: valArea
                visible: !root.solo
                width: root.showMiniGauge ? miniRow.implicitWidth : val.width
                height: root.showMiniGauge ? miniRow.implicitHeight : val.height
                x: root.horizontal ? lead.x + lead.width + (root.sp ? root.sp.leadGap : 0) : root.rowCompact ? (parent.width - width) / 2 : parent.width - width - (root.sp ? Tokens.pick(root.sp.padRight, root.rowCompact) : 0)   // token-lint: allow (centred)
                y: root.rowCompact ? lead.y + lead.height + (root.sp ? root.sp.gap : 0) : (parent.height - height) / 2   // token-lint: allow (centred)

                Row {
                    id: miniRow
                    visible: root.showMiniGauge
                    spacing: root.sp ? root.sp.miniTickGap : 0
                    Repeater {
                        model: root.showMiniGauge ? root.miniTicks : 0
                        Rectangle {
                            required property int index
                            anchors.verticalCenter: parent.verticalCenter
                            width: root.sp ? root.sp.miniTickW : 0
                            height: root.sp ? root.sp.miniTickH : 0
                            color: !root.c ? "transparent"
                                : index < root.miniLit
                                    ? (root.contract.level === "critical" ? root.c.critical : root.contract.level === "warning" ? root.c.accent : root.ink)
                                    : Tokens.alpha(root.ink, "empty")
                        }
                    }
                }

                Rectangle {
                    id: val
                    visible: !root.showMiniGauge
                    readonly property bool tagged: root.tagLook !== "" && root.look !== "muted"
                    readonly property real px: tagged && root.sp ? root.sp.tagPadX : 0
                    readonly property real py: tagged && root.sp ? root.sp.tagPadY : 0
                    width: (root.dots ? dotRow.implicitWidth : txt.implicitWidth) + px + px
                    height: (root.dots ? dotRow.implicitHeight : txt.implicitHeight) + py + py
                    radius: root.tk ? root.tk.radius.small : 0
                    color: !root.c || !tagged ? (root.c ? root.c.transparent : "transparent")
                        : root.tagLook === "notice" ? Tokens.mark(root.contract)
                        : root.tagLook === "warning" ? root.c.accent
                        : root.tagLook === "critical" ? root.c.critical
                        : root.c.surface
                    border.width: tagged && root.tagLook === "critical" && root.tk ? root.tk.border.tag : 0
                    border.color: !root.c ? "transparent" : root.c.wellInk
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
                                color: !root.c ? "transparent" : index < root.signal ? root.ink : root.c.inkMuted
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
                        opacity: root.look === "muted" && root.tk ? root.tk.opacity.muted : 1
                        color: !root.c ? "transparent"
                            : root.tagLook === "notice" ? Tokens.markInk(root.contract)
                            : root.tagLook === "warning" ? root.c.accentInk
                            : root.tagLook === "critical" ? root.c.criticalInk
                            : root.tagLook === "error" ? root.c.critical
                            : root.ink
                        text: root.value
                    }
                }
            }
        }

        // Axis-symmetric inline-expanded arrowless 15-tick extended gauge inside `well`.
        Item {
            id: expandedView
            anchors.fill: parent
            visible: root.inlineOpen
            opacity: root.inlineProgress

            // Horizontal bar layout: [CODE] [||||||||||.....] [74%]
            Row {
                visible: root.horizontal
                anchors.centerIn: parent
                spacing: root.sp ? root.sp.gaugePadX : 0
                BText {
                    anchors.verticalCenter: parent.verticalCenter
                    role: "mono"; size: "rowState"; weight: "bold"
                    Strike { over: parent; visible: root.look === "muted" }
                    color: root.c ? (root.look === "muted" ? root.c.inkGhost : root.c.wellInk) : "transparent"
                    text: root.codeText
                }
                Row {
                    anchors.verticalCenter: parent.verticalCenter
                    spacing: root.sp ? root.sp.gaugeTickGap : 0
                    Repeater {
                        model: root.inlineOpen ? root.gaugeTicks : 0
                        Rectangle {
                            required property int index
                            anchors.verticalCenter: parent.verticalCenter
                            width: root.sp ? root.sp.gaugeTickW : 0
                            height: root.sp ? root.sp.gaugeTickH : 0
                            color: !root.c ? "transparent"
                                : root.look !== "muted" && index < root.gaugeLit
                                    ? (root.contract.level === "critical" ? root.c.critical : root.c.accent)
                                    : Tokens.alpha(root.c.wellInk, "empty")
                        }
                    }
                }
                BText {
                    anchors.verticalCenter: parent.verticalCenter
                    role: "mono"; size: "rowState"; weight: "bold"
                    color: root.c ? (root.look === "muted" ? root.c.inkGhost : root.c.wellInk) : "transparent"
                    text: root.value
                }
            }

            // Vertical bar layout: expands vertically inline along the rail (no horizontal peek).
            Column {
                visible: !root.horizontal
                anchors.centerIn: parent
                spacing: root.sp ? root.sp.gaugePadY : 0
                BText {
                    anchors.horizontalCenter: parent.horizontalCenter
                    role: "mono"; size: "rowState"; weight: "bold"
                    Strike { over: parent; visible: root.look === "muted" }
                    color: root.c ? (root.look === "muted" ? root.c.inkGhost : root.c.wellInk) : "transparent"
                    text: root.codeText
                }
                Column {
                    anchors.horizontalCenter: parent.horizontalCenter
                    spacing: root.sp ? root.sp.gaugeTickGap : 0
                    Repeater {
                        model: root.inlineOpen ? root.gaugeTicks : 0
                        Rectangle {
                            required property int index
                            anchors.horizontalCenter: parent.horizontalCenter
                            width: root.sp ? root.sp.gaugeTickH : 0
                            height: root.sp ? root.sp.gaugeTickW : 0
                            readonly property int fromBottom: root.gaugeTicks - 1 - index
                            color: !root.c ? "transparent"
                                : root.look !== "muted" && fromBottom < root.gaugeLit
                                    ? (root.contract.level === "critical" ? root.c.critical : root.c.accent)
                                    : Tokens.alpha(root.c.wellInk, "empty")
                        }
                    }
                }
                BText {
                    anchors.horizontalCenter: parent.horizontalCenter
                    role: "mono"; size: "rowState"; weight: "bold"
                    color: root.c ? (root.look === "muted" ? root.c.inkGhost : root.c.wellInk) : "transparent"
                    text: root.value
                }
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
            onContainsMouseChanged: {
                if (containsMouse) root.startInline();
                else if (root.inlineActive) root.endInline(false);
            }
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
                root.startInline();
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
