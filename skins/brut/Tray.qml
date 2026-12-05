pragma ComponentBehavior: Bound

import QtQuick

// The tray grid (CARGO 04 TRY): the items' own icons (SNI), 4 columns (2 in compact). Hidden
// when there are none; an error is stated. Input as plain's tray: left activate (or the menu
// for menu-only items), right the menu, middle secondary, wheel scroll.
Item {
    id: root
    required property var contract
    property var bar: null
    property var barWindow: null
    property var skin: null
    property bool compact: false
    property string edge: "left"
    readonly property var items: contract.detail.items ?? []
    readonly property bool failed: contract.state === "error" || contract.state === "unavailable"
    readonly property bool hidden: !failed && items.length === 0
    readonly property real preferredLength: Math.ceil(plate.implicitHeight)   // whole pixels: crisp borders below
    implicitHeight: preferredLength
    visible: !hidden
    readonly property var sp: Tokens.ok ? Tokens.t.space.tray : null
    readonly property real pad: Tokens.ok ? Tokens.pick(Tokens.t.space.barPad, compact) : 0

    Plate {
        id: plate
        anchors { left: parent.left; right: parent.right; leftMargin: root.pad; rightMargin: root.pad }
        compact: root.compact
        code: Tokens.ok ? Tokens.t.codes.tray : null
        Item {
            width: parent.width
            height: implicitHeight
            implicitHeight: (root.failed ? why.implicitHeight : grid.implicitHeight) + (root.sp ? root.sp.pad * 2 : 0)   // token-lint: allow (pad on both sides)
            BText {
                id: why
                visible: root.failed
                anchors.centerIn: parent
                role: "mono"; size: "code"
                color: Tokens.ok ? Tokens.t.color.critical : "transparent"
                text: Tokens.ok ? (root.contract.state === "error" ? Tokens.t.codes.words.error : Tokens.t.codes.words.unavailable) : ""
            }
            Grid {
                id: grid
                visible: !root.failed
                anchors { top: parent.top; horizontalCenter: parent.horizontalCenter; topMargin: root.sp ? root.sp.pad : 0 }
                columns: root.sp ? Tokens.pick(root.sp.columns, root.compact) : 1
                spacing: root.sp ? root.sp.gap : 0
                Repeater {
                    model: root.items
                    Item {
                        id: cell
                        required property var modelData
                        width: root.sp ? root.sp.cell : 0
                        height: width
                        Image {
                            anchors.centerIn: parent
                            width: root.sp ? root.sp.icon : 0
                            height: width
                            sourceSize: Qt.size(width, height)
                            source: cell.modelData.icon
                            fillMode: Image.PreserveAspectFit
                        }
                        Rectangle {   // asks for attention: an orange underline
                            visible: cell.modelData.status === "needsAttention"
                            anchors { left: parent.left; right: parent.right; bottom: parent.bottom }
                            height: Tokens.ok ? Tokens.t.border.bar : 0
                            color: Tokens.ok ? Tokens.t.color.warning : "transparent"
                        }
                        MouseArea {
                            anchors.fill: parent
                            acceptedButtons: Qt.LeftButton | Qt.RightButton | Qt.MiddleButton
                            onClicked: (m) => {
                                const key = cell.modelData.key;
                                const wantMenu = m.button === Qt.RightButton || (m.button === Qt.LeftButton && cell.modelData.onlyMenu);
                                if (wantMenu && cell.modelData.hasMenu) {
                                    const p = cell.mapToItem(null, 0, 0);
                                    root.contract.invoke("menu", { key, window: root.barWindow, x: p.x + cell.width, y: p.y });
                                } else if (m.button === Qt.MiddleButton) root.contract.invoke("secondaryActivate", { key });
                                else if (m.button === Qt.LeftButton) root.contract.invoke("activate", { key });
                            }
                            onWheel: (w) => root.contract.invoke("scroll", { key: cell.modelData.key, delta: w.angleDelta.y, horizontal: false })
                        }
                    }
                }
            }
        }
    }
}
