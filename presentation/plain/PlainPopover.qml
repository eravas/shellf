pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Effects
import Quickshell
import Quickshell.Wayland
import "skin.mjs" as S

// Plain popover for any Contract. Behaviour is DebugPopover's (keyboard: Tab, Enter/Space,
// Up/Down for "up"/"down", Esc; a "dismiss" action on close; closes after 30 s idle); only
// the look differs. What it shows comes from skin data: a header (icon, name, label, state),
// a meter for a 0–100 field, the detail lines the skin names, and one button per action.
// A disabled action whose reason is "current" is drawn as selected (current workspace,
// profile, output), not as greyed out. Sections and scrolling as DebugPopover: actions with a
// `section` sit under that section's header (detail.sections), and a tall popover scrolls.
PanelWindow {
    id: pop
    required property var host      // the Bar: edge, screen, closePopover()
    required property var skin
    property var contract: null
    property real atY: 0

    readonly property var t: skin.tokens
    readonly property var entry: contract ? skin.icons[contract.name] : null
    readonly property var snap: contract ? { state: contract.state, level: contract.level, label: contract.label, detail: contract.detail } : null
    readonly property var p: snap ? S.present(entry, snap) : null
    readonly property var actions: contract ? (contract.actions ?? []) : []
    readonly property var shown: actions.filter(a => !a.hidden)
    readonly property var ordered: {
        const secs = pop.contract ? (pop.contract.detail.sections ?? []) : [];
        const out = shown.filter(a => !a.section || !secs.some(s => s.key === a.section)).map(a => ({ action: a, head: null }));
        for (const sec of secs) {
            const own = shown.filter(a => a.section === sec.key);
            if (own.length === 0) continue;
            out.push({ action: null, head: sec });   // a header row: not focusable
            for (const a of own) out.push({ action: a, head: null });
        }
        return out;
    }
    readonly property bool hasIcon: p !== null && p.icon !== "" && Quickshell.hasThemeIcon(p.icon)

    visible: contract !== null
    screen: host.screen
    anchors {
        left: host.edge === "left"
        right: host.edge === "right"
        top: true
    }
    margins.top: Math.max(0, Math.min(atY, (screen ? screen.height : 768) - implicitHeight))
    margins.left: host.edge === "left" ? t.spacing.buttonGap : 0
    margins.right: host.edge === "right" ? t.spacing.buttonGap : 0
    implicitWidth: t.popover.width
    implicitHeight: Math.min(body.implicitHeight + 2 * t.spacing.popoverPadding, (screen ? screen.height : 768) - 2 * t.spacing.popoverPadding)
    exclusionMode: ExclusionMode.Normal
    exclusiveZone: 0
    color: "transparent"

    WlrLayershell.namespace: "shellf-popover"
    WlrLayershell.layer: WlrLayer.Overlay
    WlrLayershell.keyboardFocus: WlrKeyboardFocus.Exclusive

    function roleAction(role) {
        const a = actions.find(x => x.role === role && x.enabled);
        if (a) contract.invoke(a.id, a.arg);
        return !!a;
    }
    function press(a) {
        idle.restart();
        if (!a.enabled) return;
        if (contract.invoke(a.id, a.arg) && a.closes) host.closePopover();
    }
    function focusAt(i) {
        const b = buttons.itemAt(i);
        if (b && ordered[i] && ordered[i].action && ordered[i].action.enabled) b.forceActiveFocus();
        else focusFirst();
    }
    function focusFirst() {
        for (let i = 0; i < buttons.count; i++) {
            const b = buttons.itemAt(i);
            if (b && ordered[i].action && ordered[i].action.enabled) { b.forceActiveFocus(); return; }
        }
        scope.forceActiveFocus();
    }
    function reveal(item) {
        const y = item.mapToItem(body, 0, 0).y;
        if (y < flick.contentY) flick.contentY = y;
        else if (y + item.height > flick.contentY + flick.height) flick.contentY = y + item.height - flick.height;
    }

    // Same focus rule as DebugPopover: kept across updates, back to the first (safe) button
    // when the list of actions changes.
    property int focusIndex: 0
    property string actionsKey: ""
    onOrderedChanged: {
        const key = ordered.filter(o => o.action).map(o => o.action.id + JSON.stringify(o.action.arg ?? null)).join("|");
        const same = key === actionsKey;
        actionsKey = key;
        if (visible) Qt.callLater(() => same ? focusAt(focusIndex) : focusFirst());
    }
    onVisibleChanged: if (visible) { idle.restart(); Qt.callLater(focusFirst); } else idle.stop()

    Timer {
        id: idle
        interval: 30000
        onTriggered: pop.host.closePopover()
    }

    Rectangle {
        anchors.fill: parent
        color: pop.t.colors.popover
        radius: pop.t.radii.popover
        border.width: 1
        border.color: pop.t.colors.popoverBorder
    }

    FocusScope {
        id: scope
        anchors.fill: parent
        focus: true
        Keys.onPressed: (e) => {
            idle.restart();
            if (e.key === Qt.Key_Escape) { pop.host.closePopover(); e.accepted = true; }
            else if (e.key === Qt.Key_Up) { if (!pop.roleAction("up")) scope.nextItemInFocusChain(false)?.forceActiveFocus(); e.accepted = true; }
            else if (e.key === Qt.Key_Down) { if (!pop.roleAction("down")) scope.nextItemInFocusChain(true)?.forceActiveFocus(); e.accepted = true; }
        }

        Flickable {
            id: flick
            x: pop.t.spacing.popoverPadding
            y: pop.t.spacing.popoverPadding
            width: pop.implicitWidth - 2 * pop.t.spacing.popoverPadding
            height: pop.implicitHeight - 2 * pop.t.spacing.popoverPadding
            contentHeight: body.implicitHeight
            clip: true
            boundsBehavior: Flickable.StopAtBounds

            Column {
                id: body
                width: flick.width
                spacing: pop.t.spacing.popoverGap

                Row {   // header
                    spacing: pop.t.spacing.popoverGap
                    Item {
                        visible: pop.hasIcon
                        width: pop.t.icon.popover
                        height: pop.t.icon.popover
                        anchors.verticalCenter: parent.verticalCenter
                        Image {
                            id: img
                            anchors.fill: parent
                            sourceSize: Qt.size(pop.t.icon.popover, pop.t.icon.popover)
                            source: pop.hasIcon ? Quickshell.iconPath(pop.p.icon) : ""
                            visible: false
                        }
                        MultiEffect {
                            anchors.fill: img
                            source: img
                            brightness: 1.0
                            colorization: 1.0
                            colorizationColor: pop.p ? (pop.t.colors[pop.p.color] ?? pop.t.colors.fg) : pop.t.colors.fg
                        }
                    }
                    Column {
                        Text {
                            text: pop.contract ? `${pop.contract.name.charAt(0).toUpperCase()}${pop.contract.name.slice(1)}  ${pop.contract.label}` : ""
                            color: pop.t.colors.fg
                            font.pixelSize: pop.t.type.popoverTitle
                            font.bold: true
                            width: body.width - pop.t.icon.popover - pop.t.spacing.popoverGap
                            elide: Text.ElideRight
                        }
                        Text {
                            text: pop.contract ? pop.contract.state + (pop.contract.detail.error ? ` · ${pop.contract.detail.error}` : "") : ""
                            color: pop.p && pop.contract.level !== "normal" ? (pop.t.colors[pop.p.color] ?? pop.t.colors.dim) : pop.t.colors.dim
                            font.pixelSize: pop.t.type.popoverDim
                            width: body.width - pop.t.icon.popover - pop.t.spacing.popoverGap
                            wrapMode: Text.WordWrap
                        }
                    }
                }

                Rectangle {   // meter
                    readonly property var v: pop.snap ? S.meter(pop.entry, pop.snap) : null
                    visible: v !== null
                    width: body.width
                    height: pop.t.popover.meterHeight
                    radius: pop.t.radii.meter
                    color: pop.t.colors.meterTrack
                    Rectangle {
                        width: parent.width * (parent.v ?? 0) / 100
                        height: parent.height
                        radius: parent.radius
                        color: pop.p ? (pop.t.colors[pop.p.color] ?? pop.t.colors.meterFill) : pop.t.colors.meterFill
                    }
                }

                Repeater {   // detail lines the skin names
                    model: pop.snap ? S.lines(pop.entry, pop.snap) : []
                    Row {
                        required property var modelData
                        spacing: pop.t.spacing.popoverGap
                        Text {
                            text: parent.modelData.title
                            color: pop.t.colors.dim
                            font.pixelSize: pop.t.type.popoverBody
                            width: body.width * 0.38
                            elide: Text.ElideRight
                        }
                        Text {
                            text: parent.modelData.value
                            color: pop.t.colors.fg
                            font.pixelSize: pop.t.type.popoverBody
                            width: body.width * 0.62 - pop.t.spacing.popoverGap
                            wrapMode: Text.WrapAnywhere
                        }
                    }
                }

                Flow {
                    width: body.width
                    spacing: pop.t.spacing.buttonGap
                    Repeater {
                        id: buttons
                        model: pop.ordered
                        // A button (the focus target is this Item), or a section header: full
                        // width, so it starts a row and its buttons flow after it.
                        Item {
                            id: btn
                            required property var modelData
                            required property int index
                            readonly property var action: modelData.action
                            readonly property var head: modelData.head
                            readonly property bool current: action !== null && !action.enabled && action.reason === "current"
                            onActiveFocusChanged: if (activeFocus) { pop.focusIndex = index; pop.reveal(btn); }
                            width: head ? body.width : face.width
                            height: head ? headCol.implicitHeight : face.height
                            activeFocusOnTab: action !== null && action.enabled
                            Keys.onReturnPressed: if (btn.action) pop.press(btn.action)
                            Keys.onEnterPressed: if (btn.action) pop.press(btn.action)
                            Keys.onSpacePressed: if (btn.action) pop.press(btn.action)
                            Column {
                                id: headCol
                                visible: btn.head !== null
                                width: body.width
                                topPadding: btn.index > 0 ? pop.t.spacing.buttonGap : 0
                                Text {
                                    width: parent.width
                                    text: btn.head ? btn.head.title : ""
                                    color: btn.head && btn.head.level === "critical" ? pop.t.colors.critical : pop.t.colors.fg
                                    font.pixelSize: pop.t.type.popoverBody
                                    font.bold: true
                                    elide: Text.ElideRight
                                }
                                Text {
                                    width: parent.width
                                    text: btn.head ? btn.head.body : ""
                                    visible: text !== ""
                                    color: pop.t.colors.dim
                                    font.pixelSize: pop.t.type.popoverDim
                                    wrapMode: Text.Wrap
                                    maximumLineCount: 3
                                    elide: Text.ElideRight
                                }
                            }
                            Rectangle {
                                id: face
                                visible: btn.action !== null
                                width: Math.min(body.width, txt.implicitWidth + 2 * pop.t.spacing.buttonPadX)
                                height: pop.t.popover.buttonHeight
                                radius: pop.t.radii.button
                                color: btn.current ? pop.t.colors.focus : pop.t.colors.button
                                border.width: btn.activeFocus ? 2 : 0
                                border.color: pop.t.colors.focus
                                Text {
                                    id: txt
                                    anchors.centerIn: parent
                                    width: Math.min(implicitWidth, body.width - 2 * pop.t.spacing.buttonPadX)
                                    elide: Text.ElideRight
                                    text: btn.action ? btn.action.label : ""
                                    color: btn.current ? pop.t.colors.popover : btn.action && btn.action.enabled ? pop.t.colors.buttonFg : pop.t.colors.buttonDisabledFg
                                    font.pixelSize: pop.t.type.button
                                    font.bold: btn.current
                                }
                                MouseArea {
                                    anchors.fill: parent
                                    onClicked: if (btn.action) pop.press(btn.action)
                                }
                            }
                        }
                    }
                }
                Text {   // why buttons are disabled, each reason once
                    width: body.width
                    text: pop.shown.filter(a => !a.enabled && a.reason && a.reason !== "current").map(a => a.reason).filter((v, i, xs) => xs.indexOf(v) === i).slice(0, 3).join("\n")
                    visible: text !== ""
                    color: pop.t.colors.dim
                    font.pixelSize: pop.t.type.popoverDim
                    wrapMode: Text.WordWrap
                }
            }
        }
    }
}
