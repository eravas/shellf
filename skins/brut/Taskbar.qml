pragma ComponentBehavior: Bound

import QtQuick

// Running toplevel windows (CARGO 07 WIN): compact icon grid in brut tokens.
// Left click activates/unminimizes; middle click closes. Hidden when empty.
Item {
    id: root
    required property var contract
    property var bar: null
    property var barWindow: null
    property var skin: null
    property bool compact: false
    property string edge: "left"
    property bool expanded: false
    readonly property bool expandedOverlay: true
    readonly property var expandFrom: ({ x: plate.x, y: plate.y, width: plate.width, height: plate.height })
    readonly property var host: root.bar ?? root.barWindow
    readonly property var items: contract.detail.items ?? []
    readonly property bool failed: contract.state === "error" || contract.state === "unavailable"
    readonly property bool hidden: !failed && items.length === 0
    readonly property real preferredLength: Math.ceil(plate.implicitHeight)   // whole pixels: crisp borders
    implicitHeight: preferredLength
    visible: !hidden

    readonly property var c: Tokens.ok ? Tokens.t.color : null
    readonly property var sp: Tokens.ok ? Tokens.t.space.taskbar : null
    readonly property real pad: Tokens.ok ? Tokens.pick(Tokens.t.space.barPad, compact) : 0
    readonly property int cellSize: sp ? Tokens.pick(sp.cell, compact) : 0
    readonly property int iconSize: sp ? Tokens.pick(sp.icon, compact) : 0
    readonly property int previewCount: sp ? Math.min(items.length, Tokens.pick(sp.preview, compact)) : items.length
    readonly property var previewItems: items.slice(0, previewCount)
    readonly property int more: items.length - previewItems.length

    Press { host: root.host; contract: root.contract }
    Plate {
        id: plate
        anchors { left: parent.left; right: parent.right; leftMargin: root.pad; rightMargin: root.pad }
        compact: root.compact
        keepStrip: true
        code: Tokens.ok ? Tokens.t.codes.taskbar : null
        Item {
            width: parent.width
            height: implicitHeight
            implicitHeight: Math.ceil(col.implicitHeight + (root.sp ? root.sp.pad * 2 : 0))   // token-lint: allow (pad on both sides)
            Column {
                id: col
                anchors.centerIn: parent
                spacing: root.sp ? root.sp.gap : 0
                Grid {
                    id: grid
                    anchors.horizontalCenter: parent.horizontalCenter
                    columns: root.sp ? Tokens.pick(root.sp.columns, root.compact) : 1
                    spacing: root.sp ? root.sp.gap : 0
                    Repeater {
                        model: root.previewItems
                        Rectangle {
                            id: cell
                            required property var modelData
                            width: root.cellSize
                            height: root.cellSize
                            radius: Tokens.ok ? Tokens.t.radius.small : 0
                            border.width: Tokens.ok ? Tokens.t.border.row : 0
                            border.color: !root.c ? "transparent" : modelData.activated ? root.c.slotCurrentMark : root.c.divider
                            color: !root.c ? "transparent" : modelData.activated ? root.c.slotCurrent : area.containsMouse ? root.c.plateHover : root.c.plateRecess
                            opacity: modelData.minimized ? (root.sp ? root.sp.dimOpacity : 1) : 1

                            Rectangle {
                                visible: cell.modelData.activated
                                anchors { left: parent.left; top: parent.top; bottom: parent.bottom }
                                width: root.sp ? root.sp.indicator : 0
                                color: root.c ? root.c.focus : "transparent"
                            }
                            Image {
                                id: iconImg
                                anchors.centerIn: parent
                                width: root.iconSize
                                height: root.iconSize
                                sourceSize: Qt.size(width, height)
                                source: cell.modelData.icon ?? ""
                                visible: source !== "" && status === Image.Ready
                                fillMode: Image.PreserveAspectFit
                                asynchronous: true
                            }
                            BText {
                                visible: !iconImg.visible
                                anchors.centerIn: parent
                                role: "mono"; size: "code"; weight: "bold"
                                color: !root.c ? "transparent" : cell.modelData.activated ? root.c.slotCurrentInk : root.c.ink
                                text: (cell.modelData.appId || cell.modelData.title || "?").slice(0, 2).toUpperCase()   // token-lint: allow (2-letter app monogram)
                            }
                            MouseArea {
                                id: area
                                anchors.fill: parent
                                hoverEnabled: true
                                acceptedButtons: Qt.LeftButton | Qt.MiddleButton | Qt.RightButton
                                onClicked: (m) => {
                                    if (m.button === Qt.MiddleButton) root.contract.invoke("close", { key: cell.modelData.key });
                                    else if (m.button === Qt.LeftButton) root.contract.invoke("activate", { key: cell.modelData.key });
                                    else if (m.button === Qt.RightButton && root.host) root.host.togglePopover("taskbar");
                                }
                            }
                        }
                    }
                }
                BText {
                    visible: root.more > 0
                    anchors.horizontalCenter: parent.horizontalCenter
                    role: "mono"; size: "code"; weight: "bold"
                    color: root.c ? root.c.ink : "transparent"
                    text: `+${root.more}`
                }
            }
        }
    }
}
