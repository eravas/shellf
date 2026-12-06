pragma ComponentBehavior: Bound

import QtQuick
import "common"
import Quickshell
import Quickshell.Wayland
import "modes.mjs" as M

// Notification popups on `screen`, at the bar's edge, while there are any; nothing exists
// otherwise. While the history is open (`suppressed`: its popover, or the notifications
// module expanded in the bar) they are hidden: the history lists them.
// Host (Stage 10d): this file keeps the window (Overlay, at the top beside the bar, never
// the keyboard), the stack (detail.popups, which the model caps at popupsMax) and the mouse.
// Each card is the skin's `notificationPopups` view (SkinHost.windows: the active skin's,
// else plain's), or debug/NotificationsDebug.qml when presentation config says debug for
// "notifications", under the host's input wrapper, which decides what a click does:
//   left click: the "default" action if the sender gave one, else dismiss
//   right click: hide (it stays in history), wherever it lands
//   left click on an item the view marks `hitRole: "dismiss"`: dismiss
//   left click on one marked `hitRole: "action:<id>"`: that action, if the notification has it
// Card view API (root Item; the host sets its width, its implicitHeight is the card's):
//   notification  one of detail.items: id, app, summary, bodyRich, icon, image, urgency, actions
//   skin          the skin's data object (null for debug)
//   ui            hovered, hoverRole (the hitRole under the pointer, or ""), pressed
//   stackWidth, stackSpacing, marginTop, marginSide   (the view may set them) the stack's
//                 width, the gap between cards, and the window's distance from the top and
//                 from the bar's edge; read from the first card. Defaults 340, 6, 8, 0.
Scope {
    id: root
    required property var contract   // notifications
    required property var modes
    required property var skinHost
    required property string edge
    property var screen: null
    property bool suppressed: false

    readonly property bool any: !suppressed && (contract.detail.popups ?? []).length > 0
    readonly property string mode: M.modeFor(modes, "notifications", (skinHost.windows.notificationPopups?.skin ?? "debug") !== "debug")
    property var lastView: ({ view: "", reason: "" })

    function run(id, arg) { root.contract.invoke(id, arg); }
    // The hitRole of the deepest visible item under (x, y) of `item`, or "".
    function roleAt(item, x, y) {
        for (let i = item.children.length - 1; i >= 0; i--) {
            const c = item.children[i];
            if (!c.visible) continue;
            const p = item.mapToItem(c, x, y);
            if (p.x < 0 || p.y < 0 || p.x >= c.width || p.y >= c.height) continue;
            const r = roleAt(c, p.x, p.y);
            if (r !== "") return r;
        }
        const own = item.hitRole;
        return typeof own === "string" ? own : "";
    }
    // What a click does, from the host's rules; the view only says where its parts are.
    function click(n, button, role) {
        if (button === Qt.RightButton) return run("hide", { id: n.id });
        if (role === "dismiss") return run("dismiss", { id: n.id });
        if (role.startsWith("action:")) {
            const a = role.slice(7);
            if (a !== "default" && n.actions.some(x => x.id === a)) return run("invoke", { id: n.id, action: a });
        }
        if (n.actions.some(x => x.id === "default")) run("invoke", { id: n.id, action: "default" });
        else run("dismiss", { id: n.id });
    }

    LazyLoader {
        id: popupsLoader
        active: root.any
        PanelWindow {
            id: win
            FrameProbe { name: "notifications" }   // frames rendered, for the idle test (FrameMeter)
            screen: root.screen
            readonly property var d: root.contract.detail
            readonly property var cards: d.popups.map(id => d.items.find(n => n.id === id)).filter(n => n)
            property Item metrics: null      // the first card's view
            readonly property real stackWidth: metrics && metrics.stackWidth !== undefined ? metrics.stackWidth : 340
            readonly property real stackSpacing: metrics && metrics.stackSpacing !== undefined ? metrics.stackSpacing : 6
            readonly property real marginTop: metrics && metrics.marginTop !== undefined ? metrics.marginTop : 8
            readonly property real marginSide: metrics && metrics.marginSide !== undefined ? metrics.marginSide : 0

            anchors {
                left: root.edge === "left"
                right: root.edge === "right"
                top: true
            }
            margins.top: marginTop
            margins.left: root.edge === "left" ? marginSide : 0
            margins.right: root.edge === "right" ? marginSide : 0
            readonly property real maxH: screen && screen.height > 0 ? Math.max(120, screen.height - marginTop * 2) : 700
            implicitWidth: stackWidth
            implicitHeight: Math.max(1, Math.min(stack.implicitHeight, maxH))
            exclusionMode: ExclusionMode.Normal   // beside the bar's exclusive zone, not over it
            exclusiveZone: 0
            color: "transparent"
            WlrLayershell.namespace: "shellf-notifications"
            WlrLayershell.layer: WlrLayer.Overlay
            WlrLayershell.keyboardFocus: WlrKeyboardFocus.None

            // For the dump (tests): each card's rect and its views' hit areas, in this window's
            // coordinates, and the window's margins.
            function layout() {
                const cards = [];
                for (const c of stack.children) {
                    if (!c.modelData) continue;
                    const roles = [];
                    const walk = (it) => {
                        if (!it.visible) return;
                        if (typeof it.hitRole === "string" && it.hitRole !== "") {
                            const p = it.mapToItem(stack, 0, 0);
                            roles.push({ role: it.hitRole, x: p.x, y: p.y, width: it.width, height: it.height });
                        }
                        for (const k of it.children) walk(k);
                    };
                    if (c.view) walk(c.view);
                    cards.push({ id: c.modelData.id, x: c.x, y: c.y, width: c.width, height: c.height, roles });
                }
                return { marginTop: win.marginTop, marginSide: win.marginSide, width: win.stackWidth, cards };
            }

            Flickable {
                anchors.fill: parent
                contentWidth: width
                contentHeight: stack.implicitHeight
                clip: true
                interactive: contentHeight > height
                boundsBehavior: Flickable.StopAtBounds

                Column {
                    id: stack
                    width: win.stackWidth
                spacing: win.stackSpacing
                Repeater {
                    model: win.cards
                    Item {
                        id: card
                        required property var modelData
                        required property int index
                        readonly property Item view: sv.view
                        width: stack.width
                        height: sv.implicitHeight
                        QtObject {
                            id: cardUi
                            readonly property bool hovered: mouse.containsMouse
                            property string hoverRole: ""
                            readonly property bool pressed: mouse.pressed
                        }
                        SurfaceView {
                            id: sv
                            anchors.fill: parent
                            entry: root.skinHost.windows.notificationPopups ?? null
                            mode: root.mode
                            debugUrl: Qt.resolvedUrl("debug/NotificationsDebug.qml")
                            props: ({ notification: card.modelData, ui: cardUi })
                            onViewChanged: if (card.index === 0) win.metrics = view
                            onLoadedChanged: root.lastView = { view: loaded, reason }
                            onReasonChanged: root.lastView = { view: loaded, reason }
                        }
                        // The input wrapper: above the view, takes every click.
                        MouseArea {
                            id: mouse
                            anchors.fill: parent
                            hoverEnabled: true
                            acceptedButtons: Qt.LeftButton | Qt.RightButton
                            onPositionChanged: (m) => { cardUi.hoverRole = sv.view ? root.roleAt(sv.view, m.x, m.y) : ""; }
                            onExited: cardUi.hoverRole = ""
                            onClicked: (m) => root.click(card.modelData, m.button, sv.view ? root.roleAt(sv.view, m.x, m.y) : "")
                        }
                    }
                    }
                }
            }
            }
        }
    }

    function snapshot() {
        const w = popupsLoader.item;
        return { shown: any, mode, view: lastView.view, reason: lastView.reason, layout: w ? w["layout"]() : null };
    }
}
