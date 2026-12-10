pragma ComponentBehavior: Bound

import QtQuick
import "common"
import "ui"

// Visual host for an in-bar expanded module: 9-slice drop shadow, growing panel surface,
// look's frame delegate, and PopoverCore laid out once at final size and revealed by clip.
Item {
    id: root
    required property var host
    required property string edge
    readonly property bool horizontal: edge === "top" || edge === "bottom"
    required property int thickness
    required property real barWidth
    required property real barHeight
    required property var motionTokens
    required property var expState      // ExpansionState
    required property var contract
    required property var look
    required property real expWidth
    required property bool overlay
    required property var expansion     // regions.mjs expand() output
    required property var expFrom
    required property var panelRect

    readonly property real coreImplicitHeight: expCore.implicitHeight
    readonly property bool shown: expState.phase === "opening" || expState.phase === "open"
    readonly property string codexStar: codexLd.item ? codexLd.item["star"] : ""

    anchors.fill: parent

    BorderImage {
        id: expShadow
        readonly property int r: status === Image.Ready && sourceSize.width > 2 ? (sourceSize.width - 2) / 2 : 16
        z: 1
        visible: root.expState.name !== "" && root.expState.progress > 0
        x: expPanel.x - r
        y: expPanel.y - r
        width: expPanel.width + 2 * r
        height: expPanel.height + 2 * r
        opacity: root.expState.fade
        source: "common/shadow.png"
        border { left: r; right: r; top: r; bottom: r }
    }

    Item {
        id: expPanel
        z: 2
        visible: root.expState.name !== "" && (root.expState.progress > 0 || (root.expState.phase !== "idle" && root.expState.phase !== "widening"))
        readonly property var lift: root.motionTokens && root.motionTokens.lift ? root.motionTokens.lift : [0, 0]
        x: (root.edge === "right" ? root.barWidth - root.panelRect.x - root.panelRect.width : root.panelRect.x)
           + (root.horizontal ? lift[1] : (root.edge === "left" ? lift[0] : -lift[0])) * root.expState.progress
        y: (root.edge === "bottom" ? root.barHeight - root.panelRect.y - root.panelRect.height : root.panelRect.y)
           + (root.horizontal ? (root.edge === "top" ? lift[0] : -lift[0]) : lift[1]) * root.expState.progress
        width: root.panelRect.width
        height: root.panelRect.height
        clip: true
        opacity: root.expState.fade

        MouseArea {
            anchors.fill: parent
            acceptedButtons: Qt.AllButtons
            onPressed: (m) => {
                const hr = root.expansion ? root.expansion.header : null;
                if (!hr) return;
                if (root.horizontal) {
                    const onBar = root.edge === "top" ? m.y < root.thickness : m.y >= height - root.thickness;
                    if (hr.width > 0 && m.x < hr.width && onBar) root.host.closePopover();
                } else {
                    const onBar = root.edge === "left" ? m.x < root.thickness : m.x >= width - root.thickness;
                    if (hr.height > 0 && m.y < hr.height && onBar) root.host.closePopover();
                }
            }
            onWheel: (w) => { w.accepted = true; }
        }
        // The Codex, laid out once at its full size and uncovered as the panel rises.
        Loader {
            id: codexLd
            active: root.host.expRise
            z: 1
            x: root.edge === "right" ? expPanel.width - width : 0
            y: root.edge === "bottom" ? expPanel.height - height : 0
            width: root.expansion && root.expansion.panel ? root.expansion.panel.width : 0
            height: root.expansion && root.expansion.panel ? root.expansion.panel.height : 0
            focus: active
            sourceComponent: CodexPanel { host: root.host; active: root.shown }
        }
        Rectangle {
            anchors.fill: parent
            color: root.look ? root.look.surfaceColor : "transparent"
        }
        Loader {
            id: expFrame
            anchors.fill: parent
            sourceComponent: root.look && !root.host.expRise ? root.look.frame : null
            property bool takesCtx: false
            onLoaded: takesCtx = expCore.opt(item, "ctx") !== undefined
            Binding { target: expFrame.item; property: "ctx"; value: ({ contract: root.contract }); when: expFrame.status === Loader.Ready && expFrame.takesCtx }
        }
        PopoverCore {
            id: expCore
            readonly property var hr: root.expansion ? root.expansion.header : null
            x: root.edge === "right" ? expPanel.width - width : 0
            y: root.edge === "bottom" ? expPanel.height - height : (hr && !root.overlay && !root.horizontal ? hr.height : 0)
            width: root.expWidth
            height: root.expansion && root.expansion.panel
                ? (!root.horizontal && hr && !root.overlay ? root.expansion.panel.height - hr.height : root.expansion.panel.height)
                : 0
            host: root.host
            contract: root.host.expRise ? null : root.contract
            active: !root.host.expRise && root.shown
            padding: root.look ? root.look.padding : 6
            rowSpacing: root.look ? root.look.rowSpacing : 4
            buttonSpacing: root.look ? root.look.buttonSpacing : 4
            frame: null
            contentOpacity: root.overlay ? root.expState.content : 1
            omit: root.look ? root.look.omit : null
            extra: root.look ? root.look.extra : null
            bodyFirst: root.look ? root.look.bodyFirst : null
            header: root.look ? root.look.header : null
            body: root.look ? root.look.body : null
            sectionHeader: root.look ? root.look.sectionHeader : null
            button: root.look ? root.look.button : null
            footer: root.look ? root.look.footer : null
        }
    }

    // Joins the risen panel to its tile, across the gap between the tiles and the bar's outer side.
    Rectangle {
        readonly property var t: root.host.expRise && root.host.expTileId !== "" ? root.host.baseRect(root.host.expTileId) : null
        readonly property real r: Tokens.ok ? Tokens.t.radius.plate : 0
        readonly property var at: !t ? ({ x: 0, y: 0, width: 0, height: 0 }) : root.horizontal
            ? root.host.placed({ x: t.x + r, y: root.thickness - root.host.padding, width: Math.max(0, t.width - r - r), height: root.host.padding })
            : root.host.placed({ x: root.thickness - root.host.padding, y: t.y + r, width: root.host.padding, height: Math.max(0, t.height - r - r) })
        z: 3
        visible: t !== null && root.expState.progress > 0
        opacity: root.expState.fade
        x: at.x
        y: at.y
        width: at.width
        height: at.height
        color: !Tokens.ok ? "transparent" : root.horizontal ? Tokens.t.color.recess : Tokens.t.color.surface   // the edge of the book it meets
    }

    function info() {
        const pp = expPanel.mapToItem(null, 0, 0);
        return Object.assign({
            mode: "inBar", component: expState.name, phase: expState.phase, progress: expState.progress, fade: expState.fade,
            panel: { x: pp.x, y: pp.y, width: expPanel.width, height: expPanel.height },
            target: expansion ? expansion.panel : null,
            from: expFrom, overlay, rise: root.host.expRise, row: expState.row, content: expState.content,
            top: expansion && expansion.panel ? expansion.panel.y : 0, side: 0, barWidth, widthLog: expState.widthLog,
            shadow: { ready: expShadow.status === Image.Ready, visible: expShadow.visible, border: expShadow.r }
        }, expCore.info());
    }
}
