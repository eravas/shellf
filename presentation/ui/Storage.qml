pragma ComponentBehavior: Bound

import QtQuick

// Removable storage: one row per volume; an encrypted volume gets the notice/encrypted indicator.
Item {
    id: root
    required property var contract
    property var tile: null
    property var bar: null
    property bool compact: false
    property string edge: "left"
    readonly property bool horizontal: edge === "top" || edge === "bottom"
    property bool expanded: false
    readonly property bool expandedOverlay: true
    readonly property var expandFrom: ({ x: plate.x, y: plate.y, width: plate.width, height: plate.height })
    readonly property var vols: contract.detail.volumes ?? []
    readonly property bool failed: contract.state === "error" || contract.state === "unavailable"
    readonly property bool hidden: !failed && vols.length === 0
    readonly property real preferredLength: Math.ceil(horizontal ? plate.implicitWidth : plate.implicitHeight)
    implicitWidth: horizontal ? preferredLength : 0
    implicitHeight: horizontal ? 0 : preferredLength
    visible: !hidden
    readonly property var tk: Tokens.ok ? Tokens.t : null
    readonly property var sp: tk ? tk.space.storage : null
    readonly property var c: tk ? tk.color : null
    readonly property real pad: tk ? Tokens.pick(tk.space.barPad, compact) : 0
    readonly property var stripCode: tk && tk.codes.strip ? (tk.codes.strip.storage ?? null) : null

    Press { host: root.bar; contract: root.contract; tileId: root.tile ? root.tile.id : "" }
    Plate {
        id: plate
        x: root.horizontal ? 0 : root.pad
        y: root.horizontal ? root.pad : 0
        width: root.horizontal ? implicitWidth : Math.max(0, parent.width - root.pad - root.pad)
        height: root.horizontal ? Math.max(0, parent.height - root.pad - root.pad) : implicitHeight
        horizontal: root.horizontal
        compact: root.compact
        tile: root.tile
        stripIndex: root.stripCode ? root.stripCode[0] : ""
        stripTag: root.stripCode ? root.stripCode[1] : ""
        Grid {
            id: list
            columns: root.horizontal ? Math.max(1, root.failed ? 1 : root.vols.length) : 1
            width: root.horizontal ? implicitWidth : parent.width
            height: root.horizontal ? parent.height : implicitHeight
            topPadding: root.sp ? Tokens.pick(root.sp.pad, root.compact) : 0
            bottomPadding: topPadding
            leftPadding: topPadding
            rightPadding: topPadding
            spacing: root.sp ? Tokens.pick(root.sp.gap, root.compact) : 0
            BText {
                visible: root.failed
                width: root.horizontal ? implicitWidth : (parent.width - parent.leftPadding - parent.rightPadding)
                height: root.horizontal ? (list.height - list.topPadding - list.bottomPadding) : implicitHeight
                horizontalAlignment: Text.AlignHCenter
                verticalAlignment: Text.AlignVCenter
                role: "mono"; size: "storage"
                color: root.c ? root.c.critical : "transparent"
                text: root.tk ? (root.contract.state === "error" ? root.tk.codes.words.error : root.tk.codes.words.unavailable) : ""
            }
            Repeater {
                model: root.failed ? [] : root.vols
                SurfaceFill {
                    id: row
                    required property var modelData
                    readonly property bool enc: modelData.encrypted === true
                    readonly property real hPadX: root.sp ? root.sp.horizontalPadX : 0
                    width: root.horizontal
                        ? Math.ceil(rowLabel.x + rowLabel.width + (root.sp ? root.sp.iconGap : 0) + sizeText.implicitWidth + hPadX)
                        : (list.width - list.leftPadding - list.rightPadding)
                    height: root.horizontal
                        ? Math.max(0, list.height - list.topPadding - list.bottomPadding)
                        : (root.sp ? Tokens.pick(root.sp.rowHeight, root.compact) : 0)
                    radius: root.tk ? root.tk.radius.small : 0
                    fillColor: root.c ? (enc ? Tokens.alpha(root.c.magic, "tint") : root.c.surface) : "transparent"
                    borderWidth: root.tk ? root.tk.border.row : 0
                    borderColor: root.c ? (modelData.error ? root.c.critical : fillColor) : "transparent"
                    clip: true
                    SurfaceFill {
                        visible: row.enc
                        anchors { left: parent.left; top: parent.top; bottom: parent.bottom; margins: row.borderWidth }
                        width: root.tk ? Tokens.pick(root.tk.edge, root.compact) : 0
                        topLeftRadius: row.radius
                        bottomLeftRadius: row.radius
                        fillColor: root.c ? root.c.magic : "transparent"
                        pattern: root.tk ? root.tk.decor.indicator.encrypted : "none"
                        patternColor: root.c ? root.c.wellInk : "transparent"
                    }
                    Row {
                        id: rowLabel
                        anchors {
                            left: parent.left; verticalCenter: parent.verticalCenter
                            leftMargin: root.sp ? (row.enc ? Tokens.pick(root.sp.encPad, root.compact) : Tokens.pick(root.sp.padX, root.compact)) : 0
                        }
                        spacing: root.sp ? root.sp.iconGap : 0
                        Icon {
                            anchors.verticalCenter: parent.verticalCenter
                            name: row.enc ? "encrypted" : "storage"
                            size: root.sp ? root.sp.icon : 0
                            ink: root.c ? (row.enc ? root.c.magic : root.c.ink) : "transparent"
                        }
                        BText {
                            visible: !root.compact
                            role: "mono"; size: "storage"
                            color: root.c ? (row.enc ? root.c.magic : root.c.ink) : "transparent"
                            text: root.tk ? (row.enc ? root.tk.codes.words.encrypted : root.tk.codes.words.storage) : ""
                        }
                    }
                    BText {
                        id: sizeText
                        anchors { right: parent.right; verticalCenter: parent.verticalCenter; rightMargin: root.horizontal ? row.hPadX : (root.sp ? Tokens.pick(root.sp.padX, root.compact) : 0) }
                        width: root.horizontal ? implicitWidth : Math.max(0, row.width - rowLabel.x - rowLabel.width - (root.sp ? root.sp.iconGap + Tokens.pick(root.sp.padX, root.compact) : 0))
                        horizontalAlignment: Text.AlignRight
                        elide: Text.ElideRight
                        role: "mono"; size: "storage"
                        color: root.c ? root.c.inkMuted : "transparent"
                        text: row.modelData.busy ? "…" : (row.modelData.sizeText ?? "")
                    }
                }
            }
        }
    }
}
