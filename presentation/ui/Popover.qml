pragma ComponentBehavior: Bound

import QtQuick
import "../common"
import "popoverLines.mjs" as PL

// shellf's expanded module look, drawn by PopoverCore inside ExpandedPanel.
PopoverBehavior {
    id: pop

    readonly property var tk: Tokens.ok ? Tokens.t : null
    readonly property var sp: tk ? tk.space.panel : null
    function pal(c) {
        if (!tk) return null;
        const kind = c ? (tk.panelKind[c.name] ?? "default") : "default";
        const roles = tk.panels[`${kind}.${tk.scheme}`] ?? tk.panels[kind];   // "clock.light": one scheme's own roles
        const out = {};
        for (const k of Object.keys(roles)) out[k] = tk.color[roles[k]];
        return out;
    }
    function isWorkspaceGrid(c) {
        return !!c && c.name === "workspace" && !!c.detail && (c.detail.slotCount ?? 0) > 0;
    }

    popWidth: tk ? tk.bar.panelWidth : 0
    padding: sp ? sp.pad : 0
    edgeGap: 0
    rowSpacing: sp ? sp.rowSpacing : 0
    buttonSpacing: sp ? sp.buttonSpacing : 0
    surfaceColor: tk ? tk.color.transparent : "transparent"
    // Network and Bluetooth: the plate is the list (its stars, its sectors); notifications have
    // a list of their own. Only the other actions get buttons.
    omit: (a, c) => pop.isWorkspaceGrid(c) || (!!c && (c.name === "tray" || c.name === "taskbar"
        || (c.name === "notifications" && !!a.section)
        || (c.name === "bluetooth" && (a.id === "connect" || a.id === "disconnect"))
        || (c.name === "network" && ["connect", "disconnect", "join", "setup"].includes(a.id))))
    // Wi-Fi and Bluetooth have a chapter each: this closes the panel and opens the Codex there.
    extra: (c) => {
        const chapter = !c ? "" : c.name === "network" ? "aether" : c.name === "bluetooth" ? "familiars" : "";
        return chapter === "" ? [] : [{ id: "openCodex", label: "open in codex", enabled: true, run: () => pop.host.openCodex(chapter) }];
    }
    bodyFirst: (c) => pop.isWorkspaceGrid(c) || (!!c && ["network", "bluetooth", "notifications"].includes(c.name)) || (!!c && (c.name === "taskbar" || c.name === "tray") && c.state === "ok")
    panelWidth: (c, maxWidth) => {
        if (c && c.name === "notifications" && tk && tk.space.history) return Math.min(maxWidth, tk.space.history.width + pop.padding + pop.padding);
        if (!c || c.name !== "taskbar" || c.state !== "ok" || !tk || !tk.space || !tk.space.taskbar) return null;
        const n = c.detail && Array.isArray(c.detail.items) ? c.detail.items.length : 0;
        if (n <= 0) return null;
        const tsp = tk.space.taskbar;
        const need = n * tsp.cardWidth + (n - 1) * tsp.panelGap + pop.padding + pop.padding;
        return Math.min(maxWidth, Math.max(tk.bar.panelWidth, need));
    }

    frame: Component {
        Rectangle {
            property var ctx: null
            readonly property var p: pop.pal(ctx ? ctx.contract : null)
            color: p ? p.bg : "transparent"
            radius: pop.tk ? pop.tk.radius.plate : 0
            border.width: pop.tk ? pop.tk.border.plate : 0
            border.color: color
        }
    }

    header: Component {
        Item {
            id: head
            property var ctx: null
            readonly property var c: ctx ? ctx.contract : null
            readonly property var p: pop.pal(c)
            readonly property bool none: !c
            width: ctx ? ctx.width : 0
            height: none ? 0 : Math.max(title.implicitHeight, stateBadge.visible ? stateBadge.implicitHeight : 0)
            visible: !none
            BText {
                id: title
                anchors.left: parent.left
                anchors.verticalCenter: parent.verticalCenter
                role: "display"; size: "panelTitle"; weight: "regular"
                color: head.p ? head.p.ink : "transparent"
                text: head.c && pop.tk ? (pop.tk.codes.titles[head.c.name] ?? head.c.name) : ""
            }
            BText {
                id: stateBadge
                anchors.right: parent.right
                anchors.verticalCenter: parent.verticalCenter
                visible: head.c !== null && head.c.level !== "normal" && head.c.state !== "ok"
                role: "mono"; size: "code"
                color: head.p ? head.p.ink : "transparent"
                text: head.c ? head.c.state.toUpperCase() : ""
            }
        }
    }

    body: Component {
        Column {
            id: body
            property var ctx: null
            readonly property var c: ctx ? ctx.contract : null
            readonly property var d: c ? c.detail ?? ({}) : ({})
            readonly property string n: c ? c.name : ""
            readonly property var p: pop.pal(c)
            readonly property real w: ctx ? ctx.width : 0
            readonly property Item focusTarget: taskbarLd.item ? (taskbarLd.item["focusTarget"] ?? null) : workspaceLd.item ? (workspaceLd.item["focusTarget"] ?? null) : trayLd.item ? (trayLd.item["focusTarget"] ?? null) : historyLd.item ? (historyLd.item["items"].length > 0 ? historyLd.item : null) : astroLd.item && astroLd.item["stars"].length > 0 ? astroLd.item : volvelleLd.item && volvelleLd.item["stars"].length > 0 ? volvelleLd.item : null
            readonly property var scrollInfo: taskbarLd.item ? (taskbarLd.item["scrollInfo"] ?? null) : historyLd.item ? historyLd.item["scrollInfo"] : null
            width: w
            spacing: pop.sp ? pop.sp.lineGap : 0

            Loader {
                id: trayLd
                active: body.n === "tray" && body.c !== null && body.c.state === "ok"
                visible: active
                sourceComponent: TrayGrid {
                    contract: body.c
                    items: body.d.items ?? []
                    interactive: true
                    edge: pop.host && pop.host.edge ? pop.host.edge : "left"
                    window: pop.host
                    columns: pop.tk ? pop.tk.space.tray.panelColumns : 1
                    spacing: pop.tk ? pop.tk.space.tray.panelGap : 0
                    cell: pop.tk ? pop.tk.space.tray.panelCell : 0
                    icon: pop.tk ? pop.tk.space.tray.panelIcon : 0
                }
            }
            Loader {
                id: taskbarLd
                active: body.n === "taskbar" && body.c !== null && body.c.state === "ok"
                visible: active
                width: body.w
                sourceComponent: TaskbarPanel {
                    width: body.w
                    contract: body.c
                    host: pop.host
                    colors: body.p
                    items: body.d.items ?? []
                }
            }
            Loader {
                id: workspaceLd
                active: pop.isWorkspaceGrid(body.c)
                visible: active
                width: body.w
                sourceComponent: WorkspacePanel {
                    width: body.w
                    contract: body.c
                    host: pop.host
                    colors: body.p
                }
            }
            Loader {
                id: astroLd
                active: body.n === "network" && body.c !== null && body.c.state !== "loading" && body.c.state !== "unavailable"
                visible: active
                sourceComponent: Astrolabe {
                    plateSize: body.w
                    activeFocusOnTab: stars.length > 0
                    onUsed: if (body.ctx) body.ctx.touch()
                    onPicked: (a) => { if (a.closes) pop.host.closePopover(); }
                    orbit: !!pop.host && !!pop.host.barState && pop.host.barState.motion === "full"
                    contract: body.c
                    networks: body.d.networks ?? []
                    activeSsid: body.d.ssid ?? ""
                    kind: body.d.kind ?? "wifi"
                }
            }
            Loader {
                id: volvelleLd
                active: body.n === "bluetooth" && body.c !== null && Array.isArray(body.d.devices)   // none without an adapter
                visible: active
                sourceComponent: BluetoothVolvelle {
                    plateSize: body.w
                    activeFocusOnTab: stars.length > 0 || activeFocus   // as for the list below
                    onPicked: (a) => { if (a.closes) pop.host.closePopover(); }
                    still: !pop.host || !pop.host.barState || pop.host.barState.motion !== "full"
                    onUsed: if (body.ctx) body.ctx.touch()
                    contract: body.c
                    devices: body.d.devices ?? []
                }
            }
            Loader {
                id: historyLd
                active: body.n === "notifications" && body.c !== null && (body.c.state === "ok" || body.c.state === "dnd")
                visible: active
                width: body.w
                sourceComponent: NotificationHistory {
                    width: body.w
                    activeFocusOnTab: items.length > 0 || activeFocus   // Qt objects to taking it from the focused item
                    contract: body.c
                    colors: body.p
                    items: body.d.items ?? []
                    maxHeight: pop.tk && pop.tk.space.history ? Math.min(pop.tk.space.history.maxHeight, pop.host.height * pop.tk.space.history.share) : 0
                    onUsed: if (body.ctx) body.ctx.touch()
                    onPicked: (a) => { if (a.closes) pop.host.closePopover(); }
                }
            }
            Repeater {
                model: PL.linesFor(body.c)
                Row {
                    id: line
                    required property var modelData
                    width: body.w
                    BText {
                        width: body.w / 3   // token-lint: allow (the key takes a third of the width)
                        visible: line.modelData[0] !== ""
                        role: "mono"; size: "panelSub"
                        color: body.p ? body.p.sub : "transparent"
                        text: line.modelData[0]
                    }
                    BText {
                        width: line.modelData[0] === "" ? body.w : body.w - body.w / 3   // token-lint: allow (the rest of the width)
                        wrapMode: Text.Wrap
                        role: "ui"; size: "panelBody"; weight: "medium"
                        color: body.p ? body.p.ink : "transparent"
                        text: line.modelData[1]
                    }
                }
            }
        }
    }

    sectionHeader: Component {
        Item {
            id: sec
            property var ctx: null
            readonly property var head: ctx ? ctx.head : null
            readonly property var c: ctx ? ctx.contract : null
            readonly property var p: pop.pal(c)
            readonly property var vol: c && c.name === "storage" && head ? (c.detail.volumes ?? []).find(v => v.key === head.key) ?? null : null
            readonly property bool striped: vol !== null && vol.encrypted === true
            width: ctx ? ctx.width : 0
            height: col.implicitHeight + (pop.sp ? pop.sp.cardPadY + pop.sp.cardPadY : 0) + (sec.ctx && sec.ctx.index > 0 && pop.sp ? pop.sp.rowSpacing : 0)
            Rectangle {
                id: secBox
                anchors.fill: parent
                anchors.topMargin: sec.ctx && sec.ctx.index > 0 ? (pop.sp ? pop.sp.rowSpacing : 0) : 0
                radius: pop.tk ? pop.tk.radius.small : 0
                color: !sec.p || !pop.tk ? "transparent" : sec.vol && sec.vol.encrypted ? Tokens.alpha(pop.tk.color.magic, "tint") : sec.p.item
                border.width: pop.tk ? pop.tk.border.row : 0
                border.color: !sec.p ? "transparent" : sec.head && sec.head.level === "critical" ? pop.tk.color.critical : sec.p.itemBorder
                clip: true
                SurfaceFill {
                    visible: sec.striped
                    anchors { left: parent.left; top: parent.top; bottom: parent.bottom; margins: parent.border.width }
                    width: pop.tk ? pop.tk.edge.expanded : 0
                    topLeftRadius: secBox.radius
                    bottomLeftRadius: secBox.radius
                    fillColor: pop.tk ? pop.tk.color.magic : "transparent"
                    pattern: pop.tk ? pop.tk.decor.indicator.encrypted : "none"
                    patternColor: pop.tk ? pop.tk.color.accentInk : "transparent"
                }
            }
            Column {
                id: col
                anchors {
                    left: parent.left; right: parent.right; bottom: parent.bottom
                    leftMargin: pop.sp ? (sec.striped ? pop.sp.cardPadLeft : pop.sp.listPadX) : 0; rightMargin: pop.sp ? pop.sp.listPadX : 0
                    bottomMargin: pop.sp ? pop.sp.cardPadY : 0
                }
                BText {
                    width: parent.width
                    elide: Text.ElideRight
                    role: "ui"; size: "panelBody"; weight: "bold"
                    color: !sec.p ? "transparent" : sec.vol && sec.vol.encrypted && pop.tk ? pop.tk.color.ink : sec.p.itemInk
                    text: sec.head ? sec.head.title : ""
                }
                BText {
                    width: parent.width
                    visible: text !== ""
                    wrapMode: Text.Wrap
                    maximumLineCount: pop.sp ? pop.sp.bodyLines : 1
                    elide: Text.ElideRight
                    role: "ui"; size: "panelSub"; weight: "regular"
                    color: !sec.p ? "transparent" : sec.vol && sec.vol.encrypted && pop.tk ? pop.tk.color.inkMuted : sec.p.itemInk
                    text: sec.head ? sec.head.body : ""
                }
            }
        }
    }

    button: Component {
        Rectangle {
            id: btn
            property var ctx: null
            readonly property var a: ctx ? ctx.action : null
            readonly property var c: ctx ? ctx.contract : null
            readonly property var p: pop.pal(c)
            readonly property bool list: a !== null && ["setDevice", "connect", "disconnect", "join", "setup", "setProfile", "setWallpaper", "setLayout"].includes(a.id)
            readonly property bool power: c !== null && c.name === "power" && pop.tk !== null && pop.tk.powerButtons[a.id] !== undefined
            readonly property bool selected: ctx !== null && ctx.current
            readonly property real half: ctx ? (ctx.width - pop.buttonSpacing) / 2 : 0   // token-lint: allow (power's buttons, two per row)
            width: !ctx ? 0 : list ? ctx.width : power ? half : Math.min(ctx.width, label.implicitWidth + (pop.sp ? pop.sp.buttonPadX + pop.sp.buttonPadX : 0))
            height: pop.sp ? (list ? pop.sp.listRow : pop.sp.buttonHeight) : 0
            radius: pop.tk ? pop.tk.radius.small : 0
            color: !p ? "transparent" : power ? pop.tk.color[pop.tk.powerButtons[a.id][0]] : selected ? p.current : p.item
            border.width: !pop.tk ? 0 : ctx && ctx.focused ? pop.sp.focusRing : pop.tk.border.row
            border.color: !p ? "transparent" : (ctx && ctx.focused) || (selected && !power) ? p.focus : p.itemBorder
            opacity: ctx && !ctx.enabled && !ctx.current ? (pop.sp ? pop.sp.disabledOpacity : 1) : 1
            readonly property color ink: !p ? "transparent" : power ? pop.tk.color[pop.tk.powerButtons[a.id][1]] : selected ? p.currentInk : p.itemInk

            Row {
                visible: btn.list
                anchors {
                    left: parent.left; right: tag.visible ? tag.left : parent.right
                    leftMargin: pop.sp ? pop.sp.listPadX : 0; rightMargin: pop.sp ? pop.sp.listPadX : 0; verticalCenter: parent.verticalCenter
                }
                spacing: pop.sp ? pop.sp.listPadX : 0
                BText {
                    anchors.verticalCenter: parent.verticalCenter
                    role: "ui"; size: "panelBody"; weight: btn.selected ? "bold" : "medium"
                    color: btn.ink
                    text: !btn.ctx ? "" : btn.ctx.label
                    width: parent.width
                    elide: Text.ElideRight
                }
            }
            BText {
                id: tag
                visible: btn.list && text !== ""
                anchors { right: parent.right; rightMargin: pop.sp ? pop.sp.listPadX : 0; verticalCenter: parent.verticalCenter }
                role: "mono"; size: "code"
                color: btn.ink
                text: !pop.tk ? "" : btn.a && btn.a.id === "setDevice" ? (btn.selected ? pop.tk.codes.deviceTags.active : pop.tk.codes.deviceTags.ready) : ""
            }
            BText {
                id: label
                visible: !btn.list
                anchors.centerIn: parent
                width: Math.min(implicitWidth, Math.max(0, btn.width - (pop.sp ? pop.sp.buttonPadX : 0)))
                elide: Text.ElideRight
                horizontalAlignment: Text.AlignHCenter
                role: "mono"; size: "button"
                color: btn.ink
                text: btn.ctx ? btn.ctx.label.toUpperCase() : ""
            }
        }
    }

    footer: Component {
        BText {
            property var ctx: null
            width: ctx ? ctx.width : 0
            wrapMode: Text.Wrap
            role: "mono"; size: "panelSub"; weight: "regular"
            readonly property var p: pop.pal(ctx ? ctx.contract : null)
            color: p ? p.sub : "transparent"
            text: ctx ? ctx.reasons.join("\n") : ""
        }
    }
}
