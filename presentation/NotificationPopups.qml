pragma ComponentBehavior: Bound

import QtQuick
import "common"
import "ui"
import Quickshell
import Quickshell.Wayland

// Notification popups on `screen`, at the bar's edge, while there are any; nothing exists
// otherwise. Suppressed while notification history is open. Nothing here deletes: closing a
// popup leaves it in the history (ui/NotificationHistory.qml), which does.
Scope {
    id: root
    required property var contract   // notifications
    required property string edge
    property var screen: null
    property bool suppressed: false

    readonly property bool any: !suppressed && (contract.detail.popups ?? []).length > 0

    function run(id, arg) { root.contract.invoke(id, arg); }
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
    function click(n, button, role) {
        if (button === Qt.RightButton || role === "hide") return run("hide", { id: n.id });
        if (role.startsWith("action:")) {
            const a = role.slice(7);
            if (a !== "default" && n.actions.some(x => x.id === a)) return run("invoke", { id: n.id, action: a });
        }
        if (n.actions.some(x => x.id === "default")) run("invoke", { id: n.id, action: "default" });
        else run("hide", { id: n.id });
    }

    LazyLoader {
        id: popupsLoader
        active: root.any
        PanelWindow {
            id: win
            FrameProbe { name: "notifications" }
            screen: root.screen
            readonly property var d: root.contract.detail
            readonly property var cards: d.popups.map(id => d.items.find(n => n.id === id)).filter(n => n)
            property Item metrics: null
            readonly property real stackWidth: metrics && metrics.stackWidth !== undefined ? metrics.stackWidth : 340
            readonly property real stackSpacing: metrics && metrics.stackSpacing !== undefined ? metrics.stackSpacing : 6
            readonly property real marginTop: metrics && metrics.marginTop !== undefined ? metrics.marginTop : 8
            readonly property real marginSide: metrics && metrics.marginSide !== undefined ? metrics.marginSide : 0

            anchors {
                left: root.edge === "left"
                right: root.edge !== "left"
                top: root.edge !== "bottom"
                bottom: root.edge === "bottom"
            }
            margins.top: root.edge !== "bottom" ? marginTop : 0
            margins.bottom: root.edge === "bottom" ? marginTop : 0
            margins.left: root.edge === "left" ? marginSide : 0
            margins.right: root.edge !== "left" ? marginSide : 0
            readonly property real maxH: screen && screen.height > 0 ? Math.max(120, screen.height - marginTop * 2) : 700
            implicitWidth: stackWidth
            implicitHeight: Math.max(1, Math.min(stack.implicitHeight, maxH))
            exclusionMode: ExclusionMode.Normal
            exclusiveZone: 0
            color: "transparent"
            WlrLayershell.namespace: "shellf-notifications"
            WlrLayershell.layer: WlrLayer.Overlay
            WlrLayershell.keyboardFocus: WlrKeyboardFocus.None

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
                return { marginTop: win.marginTop, marginSide: win.marginSide, width: win.width, height: win.height, right: win.anchors.right, bottom: win.anchors.bottom, cards };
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
                            readonly property Item view: cardView
                            width: stack.width
                            height: cardView.implicitHeight
                            Component.onCompleted: if (card.index === 0) win.metrics = cardView
                            QtObject {
                                id: cardUi
                                readonly property bool hovered: mouse.containsMouse
                                property string hoverRole: ""
                                readonly property bool pressed: mouse.pressed
                            }
                            NotificationCard {
                                id: cardView
                                width: parent.width
                                notification: card.modelData
                                ui: cardUi
                            }
                            MouseArea {
                                id: mouse
                                anchors.fill: parent
                                hoverEnabled: true
                                acceptedButtons: Qt.LeftButton | Qt.RightButton
                                onPositionChanged: (m) => { cardUi.hoverRole = root.roleAt(cardView, m.x, m.y); }
                                onExited: cardUi.hoverRole = ""
                                onClicked: (m) => root.click(card.modelData, m.button, root.roleAt(cardView, m.x, m.y))
                            }
                        }
                    }
                }
            }
        }
    }

    function snapshot() {
        const w = popupsLoader.item;
        return { shown: any, view: "NotificationCard.qml", layout: w ? w["layout"]() : null };
    }
}
