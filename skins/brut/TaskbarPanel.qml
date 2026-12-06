pragma ComponentBehavior: Bound

import QtQuick
import Quickshell.Wayland

// Expanded Windows / Taskbar panel (CARGO 07 WIN): vertical stack of window preview cards
// with live/captured ScreencopyView thumbnails where supported (Hyprland) and app icon /
// monogram fallback elsewhere. Left-click activates and closes, middle-click or X closes.
Item {
    id: root
    required property var contract
    required property var host
    property var colors: null
    property var items: []

    readonly property var tk: Tokens.ok ? Tokens.t : null
    readonly property var sp: tk ? tk.space.taskbar : null
    readonly property var c: tk ? tk.color : null
    readonly property var tags: tk ? tk.codes.windowTags : ({})
    implicitHeight: col.implicitHeight

    Column {
        id: col
        width: root.width
        spacing: root.sp ? root.sp.panelGap : 0

        Repeater {
            model: root.items
            Rectangle {
                id: card
                required property var modelData
                readonly property bool act: modelData.activated === true
                readonly property bool min: modelData.minimized === true
                readonly property var captureSource: root.contract && root.contract.captureSource ? root.contract.captureSource(modelData.key) : null
                readonly property string tagText: modelData.fullscreen ? (root.tags.fullscreen ?? "")
                    : modelData.maximized ? (root.tags.maximized ?? "")
                    : card.min ? (root.tags.minimized ?? "")
                    : card.act ? (root.tags.active ?? "") : ""
                width: col.width
                height: thumbBox.height + foot.height + border.width + border.width
                radius: root.tk ? root.tk.radius.small : 0
                border.width: root.tk ? root.tk.border.row : 0
                border.color: !root.c ? "transparent" : card.act ? root.c.slotCurrentMark : root.colors ? root.colors.itemBorder : root.c.divider
                color: !root.c ? "transparent" : root.colors ? root.colors.item : root.c.panelItem
                opacity: card.min && root.sp ? root.sp.dimOpacity : 1
                clip: true

                MouseArea {
                    id: cardArea
                    anchors.fill: parent
                    hoverEnabled: true
                    acceptedButtons: Qt.LeftButton | Qt.MiddleButton
                    cursorShape: Qt.PointingHandCursor
                    onClicked: (m) => {
                        if (m.button === Qt.MiddleButton) {
                            const last = root.items.length <= 1;
                            if (root.contract.invoke("close", { key: card.modelData.key }) && last && root.host) root.host.closePopover();
                        } else if (m.button === Qt.LeftButton) {
                            if (root.contract.invoke("activate", { key: card.modelData.key }) && root.host) root.host.closePopover();
                        }
                    }
                }

                Item {
                    id: thumbBox
                    anchors { left: parent.left; right: parent.right; top: parent.top; margins: card.border.width }
                    height: root.sp ? root.sp.thumbHeight : 0
                    clip: true

                    Rectangle {
                        anchors.fill: parent
                        color: root.c ? (cardArea.containsMouse ? root.c.plateHover : root.c.plateRecess) : "transparent"
                    }
                    Loader {
                        id: thumbLd
                        anchors.fill: parent
                        active: card.captureSource !== null
                        sourceComponent: ScreencopyView {
                            anchors.centerIn: parent
                            captureSource: card.captureSource
                            constraintSize: Qt.size(thumbBox.width, thumbBox.height)
                            live: captureSource !== null && !hasContent
                            visible: hasContent
                        }
                    }
                    Item {
                        anchors.fill: parent
                        visible: !(thumbLd.item && thumbLd.item["hasContent"] === true)
                        Image {
                            id: bigIcon
                            anchors.centerIn: parent
                            width: root.sp ? root.sp.thumbIcon : 0
                            height: width
                            sourceSize: Qt.size(width, height)
                            source: card.modelData.icon ?? ""
                            visible: source !== "" && status === Image.Ready
                            fillMode: Image.PreserveAspectFit
                            asynchronous: true
                        }
                        BText {
                            visible: !bigIcon.visible
                            anchors.centerIn: parent
                            role: "mono"; size: "panelTitle"; weight: "bold"
                            color: !root.c ? "transparent" : card.act ? root.c.focus : root.c.inkMuted
                            text: (card.modelData.appId || card.modelData.title || "?").slice(0, 2).toUpperCase()   // token-lint: allow (2-letter app monogram)
                        }
                    }
                    Rectangle {
                        visible: card.act
                        anchors { left: parent.left; top: parent.top; bottom: parent.bottom }
                        width: root.sp ? root.sp.indicator : 0
                        color: root.c ? root.c.focus : "transparent"
                    }
                    Rectangle {
                        visible: card.tagText !== ""
                        anchors { right: parent.right; top: parent.top; margins: root.sp ? root.sp.cardPadX : 0 }
                        width: tagLbl.implicitWidth + (root.sp ? root.sp.cardPadX + root.sp.cardPadX : 0)
                        height: tagLbl.implicitHeight + (root.tk ? root.tk.space.row.tagPadY + root.tk.space.row.tagPadY : 0)
                        radius: root.tk ? root.tk.radius.small : 0
                        color: !root.c ? "transparent" : card.act ? root.c.slotCurrent : root.c.plate
                        border.width: root.tk ? root.tk.border.row : 0
                        border.color: !root.c ? "transparent" : card.act ? root.c.slotCurrentMark : root.c.plateBorder
                        BText {
                            id: tagLbl
                            anchors.centerIn: parent
                            role: "mono"; size: "code"
                            color: !root.c ? "transparent" : card.act ? root.c.slotCurrentInk : root.c.ink
                            text: card.tagText
                        }
                    }
                }

                Item {
                    id: foot
                    anchors { left: parent.left; right: parent.right; bottom: parent.bottom; margins: card.border.width }
                    height: root.sp ? root.sp.cardFoot : 0
                    Rectangle {
                        anchors { left: parent.left; right: parent.right; top: parent.top }
                        height: root.tk ? root.tk.border.row : 0
                        color: root.c ? root.c.divider : "transparent"
                    }
                    Image {
                        id: footIcon
                        anchors { left: parent.left; leftMargin: root.sp ? root.sp.cardPadX : 0; verticalCenter: parent.verticalCenter }
                        width: root.sp ? root.sp.cardIcon : 0
                        height: width
                        sourceSize: Qt.size(width, height)
                        source: card.modelData.icon ?? ""
                        visible: source !== "" && status === Image.Ready
                        fillMode: Image.PreserveAspectFit
                        asynchronous: true
                    }
                    BText {
                        anchors {
                            left: footIcon.visible ? footIcon.right : parent.left
                            leftMargin: root.sp ? root.sp.cardPadX : 0
                            right: closeBtn.left
                            rightMargin: root.sp ? root.sp.cardPadX : 0
                            verticalCenter: parent.verticalCenter
                        }
                        elide: Text.ElideRight
                        role: "ui"; size: "panelBody"; weight: card.act ? "bold" : "medium"
                        color: root.colors ? root.colors.itemInk : (root.c ? root.c.ink : "transparent")
                        text: card.modelData.title || card.modelData.appId || "?"
                    }
                    Rectangle {
                        id: closeBtn
                        anchors { right: parent.right; rightMargin: root.sp ? root.sp.pad : 0; verticalCenter: parent.verticalCenter }
                        width: root.sp ? root.sp.closeBox : 0
                        height: width
                        radius: root.tk ? root.tk.radius.small : 0
                        color: !root.c ? "transparent" : closeMouse.containsMouse ? root.c.critical : root.c.transparent
                        Icon {
                            anchors.centerIn: parent
                            name: "close"
                            size: root.sp ? root.sp.closeIcon : 0
                            ink: !root.c ? "transparent" : closeMouse.containsMouse ? root.c.criticalInk : root.c.inkMuted
                        }
                        MouseArea {
                            id: closeMouse
                            anchors.fill: parent
                            hoverEnabled: true
                            cursorShape: Qt.PointingHandCursor
                            onClicked: {
                                const last = root.items.length <= 1;
                                if (root.contract.invoke("close", { key: card.modelData.key }) && last && root.host) root.host.closePopover();
                            }
                        }
                    }
                }
            }
        }
    }
}
