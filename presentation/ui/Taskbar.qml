pragma ComponentBehavior: Bound

import QtQuick

// Running toplevel windows: compact icon grid. Left click activates/unminimizes; middle click closes.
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
    readonly property var host: root.bar
    readonly property var items: contract.detail.items ?? []
    readonly property bool failed: contract.state === "error" || contract.state === "unavailable"
    readonly property bool hidden: !failed && items.length === 0
    readonly property real preferredLength: Math.ceil(horizontal ? plate.implicitWidth : plate.implicitHeight)
    implicitWidth: horizontal ? preferredLength : width
    implicitHeight: horizontal ? height : preferredLength
    visible: !hidden

    readonly property var c: Tokens.ok ? Tokens.t.color : null
    readonly property var sp: Tokens.ok ? Tokens.t.space.taskbar : null
    readonly property real pad: Tokens.ok ? Tokens.pick(Tokens.t.space.barPad, compact) : 0
    readonly property int cellSize: sp ? Tokens.pick(horizontal ? sp.horizontalCell : sp.cell, compact) : 0
    readonly property int iconSize: sp ? Tokens.pick(sp.icon, compact) : 0
    readonly property int previewCount: sp ? Math.min(items.length, Tokens.pick(sp.preview, compact)) : items.length
    readonly property var previewItems: items.slice(0, previewCount)
    readonly property int more: items.length - previewItems.length

    Press { host: root.host; contract: root.contract; tileId: root.tile ? root.tile.id : "" }
    Plate {
        id: plate
        anchors {
            left: root.horizontal ? undefined : parent.left
            right: root.horizontal ? undefined : parent.right
            top: root.horizontal ? parent.top : undefined
            bottom: root.horizontal ? parent.bottom : undefined
            leftMargin: root.horizontal ? 0 : root.pad
            rightMargin: root.horizontal ? 0 : root.pad
            topMargin: root.horizontal ? root.pad : 0
            bottomMargin: root.horizontal ? root.pad : 0
        }
        horizontal: root.horizontal
        compact: root.compact
        tile: root.tile
        Item {
            width: root.horizontal ? implicitWidth : parent.width
            implicitWidth: root.horizontal ? Math.ceil(layoutBox.implicitWidth + (root.sp ? root.sp.pad + root.sp.pad : 0)) : parent.width
            height: root.horizontal ? parent.height : implicitHeight
            implicitHeight: root.horizontal ? parent.height : Math.ceil(layoutBox.implicitHeight + (root.sp ? root.sp.pad + root.sp.pad : 0))
            Grid {
                id: layoutBox
                anchors.centerIn: parent
                columns: root.horizontal ? 2 : 1   // token-lint: allow (icons then count)
                spacing: root.sp ? root.sp.gap : 0
                horizontalItemAlignment: Grid.AlignHCenter
                verticalItemAlignment: Grid.AlignVCenter
                Grid {
                    id: grid
                    columns: root.horizontal ? Math.max(1, root.previewItems.length) : (root.sp ? Tokens.pick(root.sp.columns, root.compact) : 1)
                    spacing: root.sp ? root.sp.gap : 0
                    Repeater {
                        model: root.previewItems
                        SurfaceFill {
                            id: cell
                            required property var modelData
                            width: root.cellSize
                            height: root.cellSize
                            radius: Tokens.ok ? Tokens.t.radius.small : 0
                            borderWidth: Tokens.ok ? Tokens.t.border.row : 0
                            borderColor: !root.c ? "transparent" : modelData.activated ? root.c.accent : fillColor
                            fillColor: !root.c ? "transparent" : modelData.activated ? root.c.slotCurrent : area.containsMouse ? root.c.fillHover : root.c.fillRecess
                            opacity: modelData.minimized ? (root.sp ? root.sp.dimOpacity : 1) : 1

                            Rectangle {
                                visible: cell.modelData.activated
                                anchors {
                                    left: parent.left
                                    right: root.horizontal ? parent.right : undefined
                                    top: root.horizontal ? undefined : parent.top
                                    bottom: parent.bottom
                                }
                                width: root.horizontal ? parent.width : (root.sp ? root.sp.indicator : 0)
                                height: root.horizontal ? (root.sp ? root.sp.indicator : 0) : parent.height
                                color: root.c ? root.c.accent : "transparent"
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
                                    else if (m.button === Qt.RightButton && root.host) root.host.togglePopover("taskbar", root.tile ? root.tile.id : "");
                                }
                            }
                        }
                    }
                }
                BText {
                    visible: root.more > 0
                    role: "mono"; size: "code"; weight: "bold"
                    color: root.c ? root.c.ink : "transparent"
                    text: `+${root.more}`
                }
            }
        }
    }
}
