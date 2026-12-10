pragma ComponentBehavior: Bound

import QtQuick

// Codex Liber III: volume and microphone as large 15-tick gauges, live. Click a tick to set that
// level, wheel to step, click the code to mute.
Column {
    id: root
    property var contracts: []
    readonly property var tk: Tokens.ok ? Tokens.t : null
    readonly property var col: tk ? tk.color : null
    readonly property var sp: tk ? tk.space : null
    readonly property int ticks: sp ? sp.row.gaugeTicks : 1
    spacing: sp ? sp.lock.gap : 0

    Repeater {
        model: root.contracts
        Rectangle {
            id: plate
            required property var modelData
            readonly property var c: modelData
            readonly property var d: c.detail ?? ({})
            readonly property bool known: typeof d.percent === "number"
            readonly property bool muted: d.muted === true
            readonly property int lit: known ? Math.round(Math.max(0, Math.min(100, d.percent)) * root.ticks / 100) : 0   // token-lint: allow (percent)
            function role(r) {
                const a = (c.actions ?? []).find(x => x.role === r && x.enabled);
                if (a) c.invoke(a.id, a.arg ?? {});
            }
            width: root.width
            height: col.implicitHeight + (root.sp ? root.sp.lock.pad + root.sp.lock.pad : 0)
            radius: root.tk ? root.tk.radius.plate : 0
            color: root.col ? root.col.well : "transparent"
            border.width: root.tk ? root.tk.border.plate : 0
            border.color: root.col ? root.col.frame : "transparent"

            WheelHandler {
                acceptedDevices: PointerDevice.Mouse | PointerDevice.TouchPad
                onWheel: (w) => plate.role(w.angleDelta.y > 0 ? "up" : "down")
            }
            Column {
                id: col
                anchors {
                    left: parent.left; right: parent.right; verticalCenter: parent.verticalCenter
                    leftMargin: root.sp ? root.sp.lock.pad : 0; rightMargin: root.sp ? root.sp.lock.pad : 0
                }
                spacing: root.sp ? root.sp.lock.gap : 0
                Item {
                    width: parent.width
                    height: reading.implicitHeight
                    BText {
                        id: code
                        anchors.verticalCenter: parent.verticalCenter
                        role: "mono"; size: "panelTitle"; weight: "bold"
                        color: root.col ? (plate.muted ? root.col.inkGhost : root.col.wellInk) : "transparent"
                        text: root.tk && root.tk.codes.strip[plate.c.name] ? root.tk.codes.strip[plate.c.name][1] : plate.c.name
                        Strike { over: parent; visible: plate.muted }
                        MouseArea {
                            anchors.fill: parent
                            cursorShape: Qt.PointingHandCursor
                            onClicked: plate.role("primary")
                        }
                    }
                    BText {
                        id: reading
                        anchors.right: parent.right
                        role: "mono"; size: "clockTime"; weight: "bold"
                        color: root.col ? (plate.muted ? root.col.inkGhost : root.col.wellInk) : "transparent"
                        text: plate.known ? `${Math.round(plate.d.percent)}%` : plate.c.label
                    }
                }
                Row {
                    id: gauge
                    width: parent.width
                    spacing: root.sp ? root.sp.strip.gap : 0
                    Repeater {
                        model: root.ticks
                        Rectangle {
                            id: tick
                            required property int index
                            width: (gauge.width - gauge.spacing * (root.ticks - 1)) / root.ticks
                            height: root.sp ? root.sp.dialog.fieldHeight : 0
                            color: !root.col ? "transparent"
                                : index < plate.lit ? (plate.muted ? root.col.inkGhost : root.col.accent)
                                : Tokens.alpha(root.col.wellInk, "tint")
                            MouseArea {
                                anchors.fill: parent
                                cursorShape: Qt.PointingHandCursor
                                onClicked: plate.c.invoke("set", { percent: Math.round((tick.index + 1) * 100 / root.ticks) })   // token-lint: allow (percent)
                            }
                        }
                    }
                }
            }
        }
    }
}
