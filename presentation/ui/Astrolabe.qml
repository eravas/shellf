pragma ComponentBehavior: Bound

import QtQuick
import "astrolabe.mjs" as Astro

// Alchemical Celestial Astrolabe for Network (Air / Earth) popovers & Codex Liber I.
// Pure QtQuick Canvas + Tokens (zero shaders, zero timers when hidden).
Item {
    id: root

    property var contract: null
    property var networks: []
    property string activeSsid: ""
    property string kind: "wifi"
    property real plateSize: 216   // token-lint: allow (square astrolabe canvas diameter)

    implicitWidth: plateSize
    implicitHeight: plateSize

    readonly property var tk: Tokens.ok ? Tokens.t : null
    readonly property var col: tk ? tk.color : null
    property real reteAngle: 0

    // The rete sweeps into place once each time the plate is shown, then stops: a
    // looping orbit would repaint the Canvas every frame while a popover or the Codex
    // is open (the rest rule; tests/static.sh). To bring the orbit back, restore
    // `loops: Animation.Infinite` and mark it `rest-ok:` with the reason.
    NumberAnimation {
        id: sweep
        target: root
        property: "reteAngle"
        from: -60   // token-lint: allow (rete sweep start, degrees)
        to: 0
        duration: 900   // token-lint: allow (one-shot rete sweep)
        easing.type: Easing.OutCubic   // token-lint: allow (one-shot rete sweep curve)
    }
    onVisibleChanged: if (visible) sweep.restart()
    Component.onCompleted: if (visible) sweep.restart()

    onReteAngleChanged: dial.requestPaint()
    onNetworksChanged: dial.requestPaint()
    onActiveSsidChanged: dial.requestPaint()
    onKindChanged: dial.requestPaint()
    onColChanged: dial.requestPaint()

    Rectangle {
        anchors.fill: parent
        color: root.col ? root.col.ground : "transparent"
        border.width: root.tk ? root.tk.border.hairline : 1
        border.color: root.col ? root.col.line : "transparent"
        radius: root.tk ? root.tk.radius.small : 0

        Canvas {
            id: dial
            anchors.fill: parent
            onPaint: {
                if (!root.col || !root.tk) return;
                Astro.paintDial(
                    getContext("2d"), width, height, root.col,
                    Tokens.alpha(root.col.ink, root.tk.opacity.dither),
                    root.networks, root.activeSsid, root.kind, root.reteAngle
                );
            }
        }

        Repeater {
            model: Astro.visibleNetworks(root.networks)
            Item {
                id: star
                required property var modelData
                required property int index
                readonly property var pos: Astro.nodePos(modelData, index, root.width, root.height)
                readonly property bool active: !!modelData.connected || (root.activeSsid !== "" && modelData.name === root.activeSsid)
                x: pos.x - 6   // token-lint: allow (center star hit target)
                y: pos.y - 6   // token-lint: allow (center star hit target)
                width: 12   // token-lint: allow (star hit box)
                height: 12   // token-lint: allow (star hit box)

                Rectangle {
                    anchors.centerIn: parent
                    width: star.active ? 12 : 9   // token-lint: allow (celestial node ring)
                    height: width
                    radius: width / 2   // token-lint: allow (circle)
                    color: root.col ? root.col.surface : "transparent"
                    border.width: 1.5   // token-lint: allow (node ring stroke)
                    border.color: root.col ? (star.active ? root.col.accent : root.col.inkMuted) : "transparent"

                    Rectangle {
                        anchors.centerIn: parent
                        width: star.active ? 4 : 3   // token-lint: allow (star core dot)
                        height: width
                        radius: width / 2   // token-lint: allow (circle)
                        color: root.col ? (star.active ? root.col.accent : root.col.inkMuted) : "transparent"
                    }
                }

                BText {
                    anchors.left: parent.right
                    anchors.leftMargin: 3   // token-lint: allow (star label offset)
                    anchors.verticalCenter: parent.verticalCenter
                    role: "mono"
                    size: "code"
                    color: root.col ? (star.active ? root.col.ink : root.col.inkMuted) : "transparent"
                    text: star.modelData.name ?? ""
                }

                MouseArea {
                    anchors.fill: parent
                    cursorShape: Qt.PointingHandCursor
                    onClicked: {
                        if (!root.contract) return;
                        const n = star.modelData;
                        if (n.connected) root.contract.invoke("disconnect", { name: n.name });
                        else if (n.known) root.contract.invoke("connect", { name: n.name });
                        else root.contract.invoke("setup", { name: n.name });
                    }
                }
            }
        }
    }
}
