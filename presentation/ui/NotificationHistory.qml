pragma ComponentBehavior: Bound

import QtQuick
import Quickshell
import "stepper.mjs" as Step
import "notificationHistory.mjs" as H

// The notifications panel's list: everything the popups showed, newest first, until it is
// deleted here. At most `maxHeight` tall, then it scrolls by itself, so the panel's buttons
// stay in view. A click, or Up/Down, selects an entry and unfolds its text; × or Delete deletes
// it. Left/Right choose among a selected entry's actions, Enter runs the chosen one. Tab leaves
// the list (with fifty entries it must not stop at each).
Item {
    id: root

    property var contract: null
    property var colors: null      // the panel's roles (Popover.pal)
    property var items: []
    property real maxHeight: 0
    property string selected: ""   // an item's id, as text
    property int chosen: 0         // which of its actions Enter runs
    signal used()
    signal picked(var action)

    readonly property var tk: Tokens.ok ? Tokens.t : null
    readonly property var col: tk ? tk.color : null
    readonly property var sp: tk ? tk.space.panel : null
    readonly property var hs: tk ? tk.space.history ?? null : null
    readonly property var keys: items.map(n => String(n.id))
    readonly property var byKey: {
        const m = {};
        for (const n of items) m[String(n.id)] = n;
        return m;
    }
    readonly property bool scrolls: list.implicitHeight > maxHeight
    readonly property var scrollInfo: ({ scrollY: flick.contentY, contentHeight: flick.contentHeight, viewHeight: flick.height })

    implicitHeight: items.length === 0 ? none.implicitHeight : Math.min(list.implicitHeight, maxHeight)

    // The actions an entry offers, as the contract lists them (so invoke() accepts them).
    function offers(key) {
        return contract ? (contract.actions ?? []).filter(a => a.id === "invoke" && String(a.arg.id) === key) : [];
    }
    function select(key) {
        selected = key;
        chosen = 0;
        Qt.callLater(reveal);   // after the entry has unfolded
    }
    function reveal() {
        const i = keys.indexOf(selected);
        const row = i >= 0 ? rows.itemAt(i) : null;
        if (row) flick.contentY = Math.max(0, Math.min(H.scrollTo(flick.contentY, flick.height, row.y, row.height), flick.contentHeight - flick.height));
    }
    function step(delta) {
        const to = Step.stepName(keys, selected, delta, false);
        if (to !== "") select(to);   // stays on the first and the last
        return keys.length > 0;
    }
    function remove(key) {
        const n = byKey[key];
        if (!n || !contract) return false;
        const next = key === selected ? H.afterDelete(keys, key) : selected;
        if (contract.invoke("dismiss", { id: n.id })) select(next);
        return true;
    }
    function run(action) {
        if (action && contract && contract.invoke(action.id, action.arg)) picked(action);
    }
    Keys.onPressed: (e) => {
        const acts = selected !== "" ? offers(selected) : [];
        if (e.key === Qt.Key_Down) e.accepted = step(1);
        else if (e.key === Qt.Key_Up) e.accepted = step(-1);
        else if (e.key === Qt.Key_Home) { select(keys[0] ?? ""); e.accepted = true; }
        else if (e.key === Qt.Key_End) { select(keys[keys.length - 1] ?? ""); e.accepted = true; }
        else if (e.key === Qt.Key_Left || e.key === Qt.Key_Right) {
            chosen = Math.max(0, Math.min(acts.length - 1, chosen + (e.key === Qt.Key_Right ? 1 : -1)));
            e.accepted = true;
        } else if (e.key === Qt.Key_Delete) e.accepted = remove(selected);
        else if (e.key === Qt.Key_Return || e.key === Qt.Key_Enter || e.key === Qt.Key_Space) { run(acts[chosen]); e.accepted = true; }
        else return;
        if (e.accepted) used();
    }
    // An entry that went by itself (its app closed it) takes the selection with it.
    onKeysChanged: if (selected !== "" && !keys.includes(selected)) selected = ""

    BText {
        id: none
        visible: root.items.length === 0
        width: root.width
        role: "ui"; size: "panelBody"; weight: "regular"
        color: root.colors ? root.colors.sub : "transparent"
        text: "Nothing to read."
    }

    Flickable {
        id: flick
        anchors.fill: parent
        visible: root.items.length > 0
        contentHeight: list.implicitHeight
        clip: true
        interactive: root.scrolls
        boundsBehavior: Flickable.StopAtBounds
        onContentYChanged: root.used()   // reading on is input too: the panel stays open

        Column {
            id: list
            width: flick.width - (root.scrolls && root.hs ? root.hs.thumb + root.hs.gap : 0)
            spacing: root.hs ? root.hs.gap : 0

            Repeater {
                id: rows
                // By id, so a deleted or a new entry leaves the others, and the scroll, alone.
                model: ScriptModel { values: root.keys }
                Rectangle {
                    id: row
                    required property string modelData
                    readonly property string hitRole: `note:${modelData}`
                    readonly property var n: root.byKey[modelData] ?? null
                    readonly property bool on: root.selected === modelData
                    readonly property bool critical: n !== null && n.urgency === "critical"
                    readonly property var acts: root.offers(modelData)
                    readonly property string pic: !n ? "" : n.image !== "" ? n.image : n.icon !== "" && Quickshell.hasThemeIcon(n.icon) ? Quickshell.iconPath(n.icon) : ""
                    width: list.width
                    height: text.implicitHeight + (root.sp ? root.sp.cardPadY + root.sp.cardPadY : 0)
                    radius: root.tk ? root.tk.radius.small : 0
                    color: root.colors ? root.colors.item : "transparent"
                    border.width: !root.tk ? 0 : on && root.activeFocus ? root.sp.focusRing : root.tk.border.row
                    border.color: !root.colors ? "transparent" : on ? root.colors.focus : critical ? root.col.critical : root.colors.itemBorder

                    SurfaceFill {
                        id: edge
                        anchors { left: parent.left; top: parent.top; bottom: parent.bottom; margins: row.border.width }
                        width: root.tk ? root.tk.edge.expanded : 0
                        topLeftRadius: row.radius
                        bottomLeftRadius: row.radius
                        fillColor: !root.col ? "transparent" : row.critical ? root.col.critical : root.col.accent
                        pattern: !root.tk ? "none" : row.critical ? root.tk.decor.indicator.critical : root.tk.decor.indicator.notice
                        patternColor: !root.col ? "transparent" : row.critical ? root.col.criticalInk : root.col.accentInk
                    }
                    MouseArea {
                        anchors.fill: parent
                        cursorShape: Qt.PointingHandCursor
                        onClicked: { root.forceActiveFocus(); root.used(); root.select(row.on ? "" : row.modelData); }
                    }
                    Column {
                        id: text
                        anchors {
                            left: parent.left; leftMargin: root.sp ? root.sp.cardPadLeft : 0
                            right: bin.left; rightMargin: root.hs ? root.hs.gap : 0
                            top: parent.top; topMargin: root.sp ? root.sp.cardPadY : 0
                        }
                        spacing: root.sp ? root.sp.lineGap : 0
                        Row {
                            spacing: root.hs ? root.hs.gap : 0
                            Image {
                                id: picture
                                anchors.verticalCenter: parent.verticalCenter
                                width: root.hs ? root.hs.icon : 0
                                height: width
                                sourceSize: Qt.size(width, height)
                                fillMode: Image.PreserveAspectFit
                                source: row.pic
                                visible: row.pic !== "" && status === Image.Ready
                                asynchronous: true
                            }
                            BText {
                                anchors.verticalCenter: parent.verticalCenter
                                width: Math.min(implicitWidth, text.width - (picture.visible ? picture.width + parent.spacing : 0))
                                elide: Text.ElideRight
                                textFormat: Text.PlainText
                                role: "mono"; size: "cardApp"; weight: "bold"
                                color: !root.col ? "transparent" : row.critical ? root.col.critical : root.col.inkMuted
                                text: !row.n ? "" : [H.stamp(row.n.time, Date.now()), (row.n.app ?? "").toUpperCase()].filter(s => s).join(" · ")
                            }
                        }
                        BText {
                            width: parent.width
                            wrapMode: Text.Wrap
                            maximumLineCount: row.on && root.hs ? root.hs.lines : 1
                            elide: Text.ElideRight
                            textFormat: Text.PlainText
                            role: "ui"; size: "cardSummary"; weight: "bold"
                            color: root.colors ? root.colors.itemInk : "transparent"
                            text: row.n ? row.n.summary || "(no summary)" : ""
                        }
                        BText {
                            width: parent.width
                            visible: text !== ""
                            wrapMode: Text.Wrap
                            maximumLineCount: row.on && root.hs ? root.hs.lines : root.sp ? root.sp.bodyLines : 1
                            elide: Text.ElideRight
                            textFormat: Text.StyledText
                            role: "ui"; size: "cardBody"; weight: "regular"
                            color: root.colors ? root.colors.itemInk : "transparent"
                            text: row.n ? row.n.bodyRich : ""
                        }
                        Flow {
                            width: parent.width
                            visible: row.acts.length > 0
                            spacing: root.hs ? root.hs.gap : 0
                            Repeater {
                                model: row.acts
                                Rectangle {
                                    id: act
                                    required property var modelData
                                    required property int index
                                    readonly property string hitRole: `noteaction:${row.modelData}:${modelData.arg.action}`
                                    readonly property bool next: row.on && root.activeFocus && root.chosen === index
                                    width: Math.min(text.width, label.implicitWidth + (root.sp ? root.sp.buttonPadX + root.sp.buttonPadX : 0))
                                    height: root.sp ? root.sp.buttonHeight : 0
                                    radius: root.tk ? root.tk.radius.small : 0
                                    color: !root.colors ? "transparent" : next || actMouse.containsMouse ? root.colors.current : root.colors.bg
                                    border.width: root.tk ? root.tk.border.row : 0
                                    border.color: !root.colors ? "transparent" : next ? root.colors.focus : root.colors.itemBorder
                                    BText {
                                        id: label
                                        anchors.centerIn: parent
                                        width: Math.min(implicitWidth, parent.width)
                                        elide: Text.ElideRight
                                        textFormat: Text.PlainText
                                        role: "mono"; size: "button"; weight: "bold"
                                        color: !root.colors ? "transparent" : act.next || actMouse.containsMouse ? root.colors.currentInk : root.colors.itemInk
                                        text: act.modelData.label.toUpperCase()
                                    }
                                    MouseArea {
                                        id: actMouse
                                        anchors.fill: parent
                                        hoverEnabled: true
                                        cursorShape: Qt.PointingHandCursor
                                        onClicked: root.run(act.modelData)
                                    }
                                }
                            }
                        }
                    }
                    Item {
                        id: bin
                        readonly property string hitRole: `delete:${row.modelData}`
                        anchors { top: parent.top; right: parent.right }
                        width: root.hs ? root.hs.bin : 0
                        height: width
                        Icon {
                            anchors.centerIn: parent
                            name: "close"
                            size: root.hs ? root.hs.cross : 0
                            ink: !root.col ? "transparent" : binMouse.containsMouse ? root.col.critical : root.col.inkMuted
                        }
                        MouseArea {
                            id: binMouse
                            anchors.fill: parent
                            hoverEnabled: true
                            cursorShape: Qt.PointingHandCursor
                            onClicked: { root.used(); root.remove(row.modelData); }
                        }
                    }
                }
            }
        }
    }
    // Where in the list the view is; only there when there is more than fits.
    Rectangle {
        visible: root.scrolls && root.items.length > 0
        anchors.right: parent.right
        width: root.hs ? root.hs.thumb : 0
        radius: width
        height: Math.max(width, flick.height * flick.visibleArea.heightRatio)
        y: flick.height * flick.visibleArea.yPosition
        color: root.col ? root.col.frame : "transparent"
    }
}
