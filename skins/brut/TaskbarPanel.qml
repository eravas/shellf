pragma ComponentBehavior: Bound

import QtQuick
import Quickshell.Wayland

// Expanded Windows / Taskbar panel (CARGO 07 WIN): horizontal row of window preview cards
// across the screen inside a horizontal Flickable, with wheel scrolling and keyboard
// navigation (Left/Right/Tab/Home/End, Enter/Space activates, Delete closes, Esc dismisses).
// Live/captured ScreencopyView thumbnails where supported (Hyprland), icon/monogram fallback elsewhere.
FocusScope {
    id: root
    required property var contract
    required property var host
    property var colors: null
    property var items: []

    readonly property var tk: Tokens.ok ? Tokens.t : null
    readonly property var sp: tk ? tk.space.taskbar : null
    readonly property var c: tk ? tk.color : null
    readonly property var tags: tk ? tk.codes.windowTags : ({})
    readonly property real cardW: sp ? sp.cardWidth : 0
    readonly property real cardGap: sp ? sp.panelGap : 0
    readonly property real cardH: sp && tk ? sp.thumbHeight + sp.cardFoot + tk.border.row + tk.border.row : 0
    readonly property Item focusTarget: root
    readonly property var scrollInfo: ({
        scrollX: hFlick.contentX,
        contentWidth: hFlick.contentWidth,
        viewWidth: hFlick.width,
    })

    property int selectedIndex: 0

    implicitWidth: items.length > 0 ? items.length * cardW + Math.max(0, items.length - 1) * cardGap : 0
    implicitHeight: items.length > 0 ? cardH : 0

    function revealCard(idx) {
        if (idx < 0 || idx >= items.length || hFlick.width <= 0) return;
        const x0 = idx * (cardW + cardGap);
        const x1 = x0 + cardW;
        const maxX = Math.max(0, hFlick.contentWidth - hFlick.width);
        if (x0 < hFlick.contentX) hFlick.contentX = x0;
        else if (x1 > hFlick.contentX + hFlick.width) hFlick.contentX = Math.min(maxX, x1 - hFlick.width);
    }

    Component.onCompleted: {
        const actIdx = items.findIndex(x => x.activated === true);
        selectedIndex = actIdx >= 0 ? actIdx : 0;
        Qt.callLater(() => revealCard(selectedIndex));
    }

    onItemsChanged: {
        if (items.length === 0) {
            selectedIndex = 0;
            hFlick.contentX = 0;
            return;
        }
        if (selectedIndex >= items.length) selectedIndex = items.length - 1;
        const maxX = Math.max(0, hFlick.contentWidth - hFlick.width);
        if (hFlick.contentX > maxX) hFlick.contentX = maxX;
        revealCard(selectedIndex);
    }

    Keys.onPressed: (e) => {
        const n = root.items.length;
        if (n <= 0) return;
        if (e.key === Qt.Key_Left || e.key === Qt.Key_Backtab) {
            root.selectedIndex = (root.selectedIndex - 1 + n) % n;
            root.revealCard(root.selectedIndex);
            e.accepted = true;
        } else if (e.key === Qt.Key_Right || e.key === Qt.Key_Tab) {
            root.selectedIndex = (root.selectedIndex + 1) % n;
            root.revealCard(root.selectedIndex);
            e.accepted = true;
        } else if (e.key === Qt.Key_Home) {
            root.selectedIndex = 0;
            root.revealCard(0);
            e.accepted = true;
        } else if (e.key === Qt.Key_End) {
            root.selectedIndex = n - 1;
            root.revealCard(root.selectedIndex);
            e.accepted = true;
        } else if (e.key === Qt.Key_Return || e.key === Qt.Key_Enter || e.key === Qt.Key_Space) {
            const item = root.items[root.selectedIndex];
            if (item && root.contract.invoke("activate", { key: item.key }) && root.host) root.host.closePopover();
            e.accepted = true;
        } else if (e.key === Qt.Key_Delete) {
            const item = root.items[root.selectedIndex];
            const last = n <= 1;
            if (item && root.contract.invoke("close", { key: item.key }) && last && root.host) root.host.closePopover();
            e.accepted = true;
        }
    }

    function handleWheel(w) {
        const maxX = Math.max(0, hFlick.contentWidth - hFlick.width);
        if (maxX <= 0) return;
        const d = w.angleDelta.y !== 0 ? w.angleDelta.y : w.angleDelta.x;
        if (d === 0) return;
        const step = root.sp ? root.sp.scrollStep : 0;
        hFlick.contentX = Math.max(0, Math.min(maxX, hFlick.contentX + (d < 0 ? step : -step)));
        w.accepted = true;
    }

    Flickable {
        id: hFlick
        anchors.fill: parent
        contentWidth: row.implicitWidth
        contentHeight: height
        flickableDirection: Flickable.HorizontalFlick
        boundsBehavior: Flickable.StopAtBounds
        clip: true

        MouseArea {
            anchors.fill: parent
            z: -1
            acceptedButtons: Qt.NoButton
            onWheel: (w) => root.handleWheel(w)
        }

        Row {
            id: row
            height: hFlick.height
            spacing: root.cardGap

            Repeater {
                model: root.items
                Rectangle {
                    id: card
                    required property var modelData
                    required property int index
                    readonly property bool act: modelData.activated === true
                    readonly property bool min: modelData.minimized === true
                    readonly property bool focusedCard: root.focus && root.selectedIndex === index
                    readonly property var captureSource: root.contract && root.contract.captureSource ? root.contract.captureSource(modelData.key) : null
                    readonly property string tagText: modelData.fullscreen ? (root.tags.fullscreen ?? "")
                        : modelData.maximized ? (root.tags.maximized ?? "")
                        : card.min ? (root.tags.minimized ?? "")
                        : card.act ? (root.tags.active ?? "") : ""
                    width: root.cardW
                    height: root.cardH
                    radius: root.tk ? root.tk.radius.small : 0
                    border.width: !root.tk ? 0 : card.focusedCard ? root.tk.space.panel.focusRing : root.tk.border.row
                    border.color: !root.c ? "transparent"
                        : card.focusedCard ? root.c.focus
                        : card.act ? root.c.slotCurrentMark
                        : root.colors ? root.colors.itemBorder : root.c.divider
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
                        onWheel: (w) => root.handleWheel(w)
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
                                onWheel: (w) => root.handleWheel(w)
                            }
                        }
                    }
                }
            }
        }
    }
}
