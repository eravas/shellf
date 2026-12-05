pragma ComponentBehavior: Bound

import QtQuick

// Removable storage (CARGO 03 STO): one row per volume, 5 px corners; an encrypted volume
// gets the cobalt striped edge and tint. Compact: icon and size only. Hidden when there are
// none; unavailable and error are stated. Click: the module (actions live in its panel).
Item {
    id: root
    required property var contract
    property var bar: null
    property var barWindow: null
    property var skin: null
    property bool compact: false
    property string edge: "left"
    // Host → view: this module is the open one. View → host: it transforms into its expanded
    // form (the panel starts at its plate, expandFrom, and covers it; the plate fades out).
    property bool expanded: false
    readonly property bool expandedOverlay: true
    readonly property var expandFrom: ({ x: plate.x, y: plate.y, width: plate.width, height: plate.height })
    readonly property var vols: contract.detail.volumes ?? []
    readonly property bool failed: contract.state === "error" || contract.state === "unavailable"
    readonly property bool hidden: !failed && vols.length === 0
    readonly property real preferredLength: Math.ceil(plate.implicitHeight)   // whole pixels: crisp borders below
    implicitHeight: preferredLength
    visible: !hidden
    readonly property var sp: Tokens.ok ? Tokens.t.space.storage : null
    readonly property var c: Tokens.ok ? Tokens.t.color : null
    readonly property real pad: Tokens.ok ? Tokens.pick(Tokens.t.space.barPad, compact) : 0

    Press { host: root.bar ?? root.barWindow; contract: root.contract }
    Plate {
        id: plate
        anchors { left: parent.left; right: parent.right; leftMargin: root.pad; rightMargin: root.pad }
        compact: root.compact
        code: Tokens.ok ? Tokens.t.codes.storage : null
        Column {
            id: list
            width: parent.width
            height: implicitHeight
            topPadding: root.sp ? Tokens.pick(root.sp.pad, root.compact) : 0
            bottomPadding: topPadding
            leftPadding: topPadding
            rightPadding: topPadding
            spacing: root.sp ? Tokens.pick(root.sp.gap, root.compact) : 0
            BText {
                visible: root.failed
                width: parent.width - parent.leftPadding - parent.rightPadding
                horizontalAlignment: Text.AlignHCenter
                role: "mono"; size: "storage"
                color: root.c ? root.c.critical : "transparent"
                text: Tokens.ok ? (root.contract.state === "error" ? Tokens.t.codes.words.error : Tokens.t.codes.words.unavailable) : ""
            }
            Repeater {
                model: root.failed ? [] : root.vols
                Rectangle {
                    id: row
                    required property var modelData
                    readonly property bool enc: modelData.encrypted === true
                    width: list.width - list.leftPadding - list.rightPadding
                    height: root.sp ? Tokens.pick(root.sp.rowHeight, root.compact) : 0
                    radius: Tokens.ok ? Tokens.t.radius.small : 0
                    color: root.c ? (enc ? root.c.storageEncrypted : root.c.storageRow) : "transparent"
                    border.width: Tokens.ok ? Tokens.t.border.row : 0
                    border.color: root.c ? (modelData.error ? root.c.critical : root.c.plateBorder) : "transparent"
                    clip: true
                    RoundTile {   // encrypted: the striped edge
                        visible: row.enc
                        anchors { left: parent.left; top: parent.top; bottom: parent.bottom; margins: row.border.width }
                        pattern: "encrypted"
                        radius: "smallInner"
                        compact: root.compact
                    }
                    Row {
                        id: rowLabel
                        anchors { left: parent.left; verticalCenter: parent.verticalCenter
                            leftMargin: root.sp ? (row.enc ? Tokens.pick(root.sp.encPad, root.compact) : Tokens.pick(root.sp.padX, root.compact)) : 0 }
                        spacing: root.sp ? root.sp.iconGap : 0
                        Icon {
                            anchors.verticalCenter: parent.verticalCenter
                            name: row.enc ? "encrypted" : "storage"
                            size: root.sp ? root.sp.icon : 0
                            ink: root.c ? root.c.ink : "transparent"
                        }
                        BText {
                            visible: !root.compact
                            role: "mono"; size: "storage"
                            color: root.c ? root.c.ink : "transparent"
                            text: Tokens.ok ? (row.enc ? Tokens.t.codes.words.encrypted : Tokens.t.codes.words.storage) : ""
                        }
                    }
                    BText {
                        anchors { right: parent.right; verticalCenter: parent.verticalCenter; rightMargin: root.sp ? Tokens.pick(root.sp.padX, root.compact) : 0 }
                        visible: !root.compact
                        // The size takes what the label leaves, and elides rather than touch it.
                        width: Math.max(0, row.width - rowLabel.x - rowLabel.width - (root.sp ? root.sp.iconGap + Tokens.pick(root.sp.padX, root.compact) : 0))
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
