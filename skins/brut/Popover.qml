pragma ComponentBehavior: Bound

import QtQuick
import "../../presentation/common"
import "calendar.mjs" as Cal

// brut's expanded modules (Stage 10e milestone 4): the look PopoverCore draws in the bar
// (in-bar expansion) or on a popover surface. Behaviour stays in the host: keys, focus,
// Esc, Tab order, actions, dismiss, idle close. This file only draws, from tokens:
//   frame          the module's own colours (panels/panelKind), the plate border, 10 px
//   header         Germania One title and the strip code; none for the level rows, whose
//                  expanded row is the control itself (DockRow declares expandedOverlay)
//   body           per component: the level control (volume, microphone, brightness:
//                  changes.md §7), battery, network and Bluetooth details, the month
//                  calendar (§9), notification and storage summaries, a status line
//   sectionHeader  a notification card head, a storage row (encrypted: the striped edge)
//   button         list rows (workspaces §8, devices, networks, profiles), power's buttons
//                  (§10), small tag buttons for the rest
//   footer         why buttons are disabled
// The level control draws mute, the steps and `set` itself, so those get no button (omit);
// focus starts on its slider (bodyFirst).
PopoverBehavior {
    id: pop
    property var skin: null

    readonly property var tk: Tokens.ok ? Tokens.t : null
    readonly property var sp: tk ? tk.space.panel : null
    readonly property var levels: ["volume", "microphone", "brightness"]
    function pal(c) {
        if (!tk) return null;
        const kind = c ? (tk.panelKind[c.name] ?? "default") : "default";
        const roles = tk.panels[kind];
        const out = {};
        for (const k of Object.keys(roles)) out[k] = tk.color[roles[k]];
        return out;
    }
    function act(c, id) { return c ? (c.actions ?? []).find(a => a.id === id) ?? null : null; }

    popWidth: tk ? tk.bar.panelWidth : 0
    padding: sp ? sp.pad : 0
    edgeGap: 0
    rowSpacing: sp ? sp.rowSpacing : 0
    buttonSpacing: sp ? sp.buttonSpacing : 0
    surfaceColor: tk ? tk.color.transparent : "transparent"
    // Tray: its actions need an item (activate, menu, …): the icons in the body are the controls.
    omit: (a, c) => !!c && ((pop.levels.includes(c.name) && ["toggleMute", "step", "set"].includes(a.id)) || c.name === "tray")
    bodyFirst: (c) => !!c && pop.levels.includes(c.name)

    frame: Component {
        Rectangle {
            property var ctx: null
            readonly property var p: pop.pal(ctx ? ctx.contract : null)
            color: p ? p.bg : "transparent"
            radius: pop.tk ? pop.tk.radius.plate : 0
            border.width: pop.tk ? pop.tk.border.plate : 0
            border.color: p ? p.border : "transparent"
        }
    }

    header: Component {
        Item {
            id: head
            property var ctx: null
            readonly property var c: ctx ? ctx.contract : null
            readonly property var p: pop.pal(c)
            readonly property bool none: !c || pop.levels.includes(c.name)
            width: ctx ? ctx.width : 0
            height: none ? 0 : Math.max(title.implicitHeight, codes.implicitHeight)
            visible: !none
            BText {
                id: title
                anchors.left: parent.left
                role: "display"; size: "panelTitle"; weight: "regular"
                color: head.p ? head.p.ink : "transparent"
                text: head.c && pop.tk ? (pop.tk.codes.titles[head.c.name] ?? head.c.name) : ""
            }
            Column {
                id: codes
                anchors.right: parent.right
                spacing: pop.sp ? pop.sp.titleGap : 0
                readonly property var code: head.c && pop.tk ? (pop.tk.codes[head.c.name] ?? (pop.tk.panelKind[head.c.name] === "dock" ? pop.tk.codes.dock : null)) : null
                BText {
                    anchors.right: parent.right
                    role: "mono"; size: "code"
                    color: head.p ? head.p.ink : "transparent"
                    text: codes.code ? `${codes.code[0]} // ${codes.code[1]}` : ""
                }
                BText {   // the module's state when it isn't plain ok: stated, never blank
                    anchors.right: parent.right
                    visible: head.c !== null && head.c.level !== "normal" && head.c.state !== "ok"
                    role: "mono"; size: "code"
                    color: head.p ? head.p.ink : "transparent"
                    text: head.c ? head.c.state.toUpperCase() : ""
                }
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
            // PopoverCore focuses this when the look asks (bodyFirst): the level slider.
            readonly property var focusTarget: control.visible ? control.slider : null
            width: w
            spacing: pop.sp ? pop.sp.lineGap : 0

            LevelControl {
                id: control
                visible: pop.levels.includes(body.n)
                width: body.w
                contract: body.c
                colors: body.p
            }
            BText {   // the device list's header (changes.md §7: 10 px mono)
                visible: control.visible && (body.c.actions ?? []).some(a => a.id === "setDevice")
                topPadding: pop.sp ? pop.sp.rowSpacing : 0
                role: "mono"; size: "code"
                color: body.p ? body.p.sub : "transparent"
                text: pop.tk ? (pop.tk.codes.sections[body.n] ?? "") : ""
            }
            TrayGrid {   // the tray: every item, with its input (the menu opens in the bar's window)
                visible: body.n === "tray" && body.c.state === "ok"
                contract: body.c
                items: visible ? body.d.items ?? [] : []
                interactive: true
                window: pop.host
                columns: pop.tk ? pop.tk.space.tray.panelColumns : 1
                spacing: pop.tk ? pop.tk.space.tray.panelGap : 0
                cell: pop.tk ? pop.tk.space.tray.panelCell : 0
                icon: pop.tk ? pop.tk.space.tray.panelIcon : 0
            }
            Calendar {
                visible: body.n === "clock"
                width: body.w
                iso: body.d.isoDate ?? ""
                colors: body.p
            }
            Repeater {   // detail lines: battery, network, Bluetooth, notifications, the rest
                model: body.n === "clock" || control.visible ? [] : body.lines()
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
            function lines() {
                const d = body.d, c = body.c;
                const out = [];
                const add = (k, v) => { if (v !== undefined && v !== null && v !== "") out.push([k, String(v)]); };
                if (!c) return out;
                if (d.error) add("ERROR", d.error);
                if (body.n === "battery") {
                    add("STATE", d.upowerState);
                    add("LEVEL", typeof d.percent === "number" ? `${d.percent}%` : "");
                    add(d.onAC ? "TO FULL" : "TO EMPTY", d.timeText);
                    add("LIMIT", typeof d.chargeLimit === "number" ? `${d.chargeLimit}%` : "");
                    add("PROFILE", d.profile);
                    if (d.profileError) add("PROFILE", d.profileError);
                } else if (body.n === "network") {
                    add("LINK", d.kind === "wifi" ? d.ssid : d.kind === "ethernet" ? d.interface : c.state);
                    add("SIGNAL", d.kind === "wifi" && typeof d.signal === "number" ? `${d.signal}%` : "");
                    add("DEVICE", d.interface);
                    add("STATUS", d.connectivity);
                    if (d.lastError) add("LAST", d.lastError);
                } else if (body.n === "bluetooth") {
                    add("ADAPTER", d.adapterState);
                    add("DEVICES", (d.devices ?? []).length > 0 ? `${(d.devices ?? []).filter(x => x.connected).length} of ${(d.devices ?? []).length} connected` : "none paired");
                    if (d.lastError) add("LAST", d.lastError);
                } else if (body.n === "notifications") {
                    add("COUNT", c.state === "off" ? "" : String(d.count ?? 0));
                    add("POPUPS", d.dnd ? "do not disturb" : "");
                    if (c.state === "off") add("", `shellf isn't the notification service${d.owner ? ` (${d.owner} is)` : ""}`);
                    if (d.storeError) add("SAVED", d.storeError);
                } else if (body.n === "storage") {
                    if ((d.count ?? 0) === 0) add("", c.state === "empty" ? "no removable storage" : c.label);
                    if (d.lastError) add("LAST", d.lastError);
                } else if (body.n === "config") {
                    add("FILE", d.path);
                    for (const k of d.keyErrors ?? []) add("KEY", typeof k === "string" ? k : JSON.stringify(k));
                    for (const x of d.notices ?? []) add(x.key ? x.key.toUpperCase() : "NOTE", x.message);
                } else if (body.n === "workspace") {
                    if (c.state !== "ok") add("STATE", c.label);
                } else if (body.n === "tray") {
                    if (c.state !== "ok") add("STATE", c.label);
                    else if ((d.items ?? []).some(i => i.status === "needsAttention")) add("", "an item asks for attention");
                } else if (body.n === "power") {
                    if (d.pending) add("CONFIRM", `${d.pending}: cancel or confirm`);
                    if (d.dryRun) add("", "dry run: nothing is done");
                } else if (body.n === "wallpaper") {
                    if (c.state === "empty") add("", `no wallpapers in ${d.dir}`);
                    else if (c.state === "ok") add("FOLDER", d.dir);
                    if (d.lastError) add("LAST", d.lastError);
                } else if (body.n === "layout") {
                    if (c.state === "ok") add("ACTIVE", d.layout);
                    else add("STATE", c.label);
                    if (d.lastError) add("LAST", d.lastError);
                } else {
                    add("STATE", c.state);
                    if (c.label !== c.state) add("NOW", c.label);
                }
                return out;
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
            readonly property bool card: c !== null && c.name === "notifications"
            readonly property var vol: c && c.name === "storage" && head ? (c.detail.volumes ?? []).find(v => v.key === head.key) ?? null : null
            readonly property bool striped: card || (vol !== null && vol.encrypted === true)
            width: ctx ? ctx.width : 0
            height: col.implicitHeight + (pop.sp ? pop.sp.cardPadY * 2 : 0)   // token-lint: allow (both sides)
            Rectangle {
                anchors.fill: parent
                anchors.topMargin: sec.ctx && sec.ctx.index > 0 ? (pop.sp ? pop.sp.rowSpacing : 0) : 0
                radius: pop.tk ? pop.tk.radius.small : 0
                color: !sec.p || !pop.tk ? "transparent" : sec.vol && sec.vol.encrypted ? pop.tk.color.storageEncrypted : sec.p.item
                border.width: pop.tk ? pop.tk.border.row : 0
                border.color: !sec.p ? "transparent" : sec.head && sec.head.level === "critical" ? pop.tk.color.critical : sec.p.itemBorder
                clip: true
                RoundTile {
                    visible: sec.striped
                    anchors { left: parent.left; top: parent.top; bottom: parent.bottom; margins: parent.border.width }
                    pattern: sec.card ? (sec.head && sec.head.level === "critical" ? "critical" : "notice") : "encrypted"
                    radius: "smallInner"
                }
            }
            Column {
                id: col
                anchors { left: parent.left; right: parent.right; bottom: parent.bottom
                    leftMargin: pop.sp ? (sec.striped ? pop.sp.cardPadLeft : pop.sp.listPadX) : 0; rightMargin: pop.sp ? pop.sp.listPadX : 0
                    bottomMargin: pop.sp ? pop.sp.cardPadY : 0 }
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
            readonly property bool list: a !== null && ["activate", "setDevice", "connect", "disconnect", "setup", "setProfile", "setWallpaper", "setLayout"].includes(a.id)
            readonly property bool power: c !== null && c.name === "power" && pop.tk !== null && pop.tk.powerButtons[a.id] !== undefined
            readonly property var ws: c && a && a.id === "activate" ? c.detail : null
            readonly property int slot: ws && a.arg ? a.arg.slot : 0
            readonly property string slotState: !ws ? "" : (ws.urgentSlots ?? []).includes(slot) ? "urgent" : (ws.activeSlots ?? []).includes(slot) ? "current"
                : (ws.existingSlots ?? []).includes(slot) ? "occupied" : "empty"
            readonly property bool selected: ctx !== null && (ctx.current || slotState === "current")
            readonly property real half: ctx ? (ctx.width - pop.buttonSpacing) / 2 : 0   // token-lint: allow (power's buttons, two per row)
            width: !ctx ? 0 : list ? ctx.width : power ? half : Math.min(ctx.width, label.implicitWidth + (pop.sp ? pop.sp.buttonPadX * 2 : 0))   // token-lint: allow (both sides)
            height: pop.sp ? (list ? pop.sp.listRow : pop.sp.buttonHeight) : 0
            radius: pop.tk ? pop.tk.radius.small : 0
            color: !p ? "transparent" : power ? pop.tk.color[pop.tk.powerButtons[a.id][0]] : selected ? p.current : p.item
            border.width: !pop.tk ? 0 : ctx && ctx.focused ? pop.sp.focusRing : pop.tk.border.row
            border.color: !p ? "transparent" : ctx && ctx.focused ? p.focus : p.itemBorder
            opacity: ctx && !ctx.enabled && !ctx.current ? (pop.sp ? pop.sp.disabledOpacity : 1) : 1
            readonly property color ink: !p ? "transparent" : power ? pop.tk.color[pop.tk.powerButtons[a.id][1]] : selected ? p.currentInk : p.itemInk

            Row {   // a list row: [glyph] label … tag
                visible: btn.list
                anchors { left: parent.left; leftMargin: pop.sp ? pop.sp.listPadX : 0; verticalCenter: parent.verticalCenter }
                spacing: pop.sp ? pop.sp.listPadX : 0
                Glyph5x5 {
                    visible: btn.ws !== null
                    anchors.verticalCenter: parent.verticalCenter
                    number: btn.slot
                    ink: btn.slotState === "current" && pop.tk ? pop.tk.color.slotCurrentInk : btn.ink
                }
                BText {
                    anchors.verticalCenter: parent.verticalCenter
                    role: "ui"; size: "panelBody"; weight: btn.selected ? "bold" : "medium"
                    color: btn.ink
                    // A workspace row: its number, and its configured name when it has one.
                    text: !btn.ctx ? "" : btn.ws && (btn.ws.slotNames ?? [])[btn.slot - 1] ? `${btn.ctx.label}  ${btn.ws.slotNames[btn.slot - 1]}` : btn.ctx.label
                    width: Math.min(implicitWidth, btn.width - (pop.sp ? pop.sp.listPadX * 4 : 0) - tag.implicitWidth)   // token-lint: allow (pads and gaps)
                    elide: Text.ElideRight
                }
            }
            BText {
                id: tag
                visible: btn.list && text !== ""
                anchors { right: parent.right; rightMargin: pop.sp ? pop.sp.listPadX : 0; verticalCenter: parent.verticalCenter }
                role: "mono"; size: "code"
                color: btn.ink
                text: !pop.tk ? "" : btn.ws ? pop.tk.codes.slotTags[btn.slotState] : btn.a && btn.a.id === "setDevice" ? (btn.selected ? pop.tk.codes.deviceTags.active : pop.tk.codes.deviceTags.ready) : ""
            }
            BText {
                id: label
                visible: !btn.list
                anchors.centerIn: parent
                width: Math.min(implicitWidth, btn.width)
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
