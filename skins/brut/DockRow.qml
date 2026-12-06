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
    readonly property bool expandedOverlay: true
    readonly property var expandFrom: ({ x: root.pad, y: bg.y, width: root.width - root.pad - root.pad, height: bg.height })
    readonly property string name: contract.name
    readonly property var d: contract.detail ?? ({})
    readonly property string st: contract.state
    readonly property bool hidden: st === "absent" && !(name === "battery" && d.profileState === "ready" && (d.profiles ?? []).length > 0)
    readonly property real preferredLength: Tokens.ok ? Tokens.pick(Tokens.t.space.row.height, compact) : 0
    implicitHeight: preferredLength
    visible: !hidden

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

    Press { host: root.bar ?? root.barWindow; contract: root.contract }
    Rectangle {
        id: bg
        // The top divider's height is left to the dock frame, which draws the divider there.
        anchors { fill: parent; leftMargin: root.inset; rightMargin: root.inset; topMargin: Tokens.ok ? Tokens.t.border.divider : 0 }
        radius: Tokens.ok ? Tokens.t.radius.small : 0
        clip: true
        color: !root.c ? "transparent" : root.look === "error" ? root.c.rowError : root.look === "unavailable" ? root.c.rowUnavailable
            : root.look === "muted" ? root.c.rowMuted : root.look === "off" ? root.c.dockOff
            : root.contract.level === "critical" ? root.c.rowCritical : root.contract.level === "warning" ? root.c.rowWarning : root.c.dockRow

        Rectangle {   // the level fill, 96 px only
            visible: !root.compact && root.look === "on" && root.level >= 0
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
            width: Tokens.ok ? Tokens.pick(Tokens.t.edge, root.compact) : 0
            RoundTile {
                visible: root.look !== "muted"
                anchors { left: parent.left; top: parent.top; bottom: parent.bottom }
                pattern: root.tagLook === "muted" ? "" : root.tagLook
                radius: "small"
                compact: root.compact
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
            x: root.compact ? (parent.width - width) / 2 : (root.sp ? Tokens.pick(root.sp.padLeft, root.compact) : 0)   // token-lint: allow (centred)
            y: root.compact ? (parent.height - height - val.height - (root.sp ? root.sp.gap : 0)) / 2 : (parent.height - height) / 2   // token-lint: allow (centred)
        }
        Rectangle {   // the value, in a tag when it carries a level or state
            id: val
            readonly property bool tagged: root.tagLook !== ""
            readonly property real px: tagged && root.sp ? root.sp.tagPadX : 0
            readonly property real py: tagged && root.sp ? root.sp.tagPadY : 0
            width: (root.dots ? dotRow.implicitWidth : txt.implicitWidth) + px + px
            height: (root.dots ? dotRow.implicitHeight : txt.implicitHeight) + py + py
            x: root.compact ? (parent.width - width) / 2 : parent.width - width - (root.sp ? Tokens.pick(root.sp.padRight, root.compact) : 0)   // token-lint: allow (centred)
            y: root.compact ? ic.y + ic.height + (root.sp ? root.sp.gap : 0) : (parent.height - height) / 2   // token-lint: allow (centred)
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
                size: word ? "rowState" : root.compact ? "rowValueCompact" : "rowValue"
                spacing: word ? "" : "rowValue"
                color: !root.c ? "transparent" : root.tagLook === "notice" ? root.c.noticeInk : root.tagLook === "warning" ? root.c.warningInk
                    : root.tagLook === "critical" ? root.c.criticalInk : root.tagLook === "error" ? root.c.errorTagInk
                    : root.tagLook === "muted" ? root.c.mutedTagInk : root.ink
                text: root.value
            }
        }
    }
}
