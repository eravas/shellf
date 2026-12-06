pragma ComponentBehavior: Bound

import QtQuick
import "common"

// Visual host for an in-bar expanded module: 9-slice drop shadow, growing panel surface,
// look's frame delegate, and PopoverCore laid out once at final size and revealed by clip.
Item {
    id: root
    required property var host
    required property string edge
    required property int thickness
    required property real barWidth
    required property bool skinBar
    required property string skinShadowUrl
    required property var expansionCfg
    required property var expState      // ExpansionState
    required property var contract
    required property var look
    required property real expWidth
    required property bool overlay
    required property var expansion     // regions.mjs expand() output
    required property var expFrom
    required property var panelRect

    readonly property real coreImplicitHeight: expCore.implicitHeight

    anchors.fill: parent

    BorderImage {
        id: expShadow
        property bool skinFailed: false
        onSkinUrlChanged: skinFailed = false
        readonly property string skinUrl: root.skinBar ? root.skinShadowUrl : ""
        readonly property bool own: skinUrl !== "" && !skinFailed
        readonly property int r: status === Image.Ready && sourceSize.width > 2 ? (sourceSize.width - 2) / 2 : 16
        onStatusChanged: if (status === Image.Error && own) {
            console.warn(`shellf bar: the skin's shadow ${skinUrl} did not load; using the common one`);
            skinFailed = true;
        }
        z: 1
        visible: root.expState.name !== "" && root.expState.progress > 0
        x: expPanel.x - r
        y: expPanel.y - r + (own ? 0 : 4)
        width: expPanel.width + 2 * r
        height: expPanel.height + 2 * r
        opacity: root.expState.fade
        source: own ? skinUrl : "common/shadow.png"
        border { left: r; right: r; top: r; bottom: r }
    }

    Item {
        id: expPanel
        z: 2
        visible: root.expState.name !== "" && (root.expState.progress > 0 || (root.expState.phase !== "idle" && root.expState.phase !== "widening"))
        readonly property var lift: root.expansionCfg && root.expansionCfg.motion && root.expansionCfg.motion.lift ? root.expansionCfg.motion.lift : [0, 0]
        x: (root.edge === "left" ? root.panelRect.x : root.barWidth - root.panelRect.x - root.panelRect.width) + (root.edge === "left" ? lift[0] : -lift[0]) * root.expState.progress
        y: root.panelRect.y + lift[1] * root.expState.progress
        width: root.panelRect.width
        height: root.panelRect.height
        clip: true
        opacity: root.expState.fade

        MouseArea {
            anchors.fill: parent
            acceptedButtons: Qt.AllButtons
            onPressed: (m) => {
                const headH = root.expansion && root.expansion.header ? root.expansion.header.height : 0;
                const onBar = root.edge === "left" ? m.x < root.thickness : m.x >= width - root.thickness;
                if (headH > 0 && m.y < headH && onBar) root.host.closePopover();
            }
            onWheel: (w) => { w.accepted = true; }
        }
        Rectangle {
            anchors.fill: parent
            color: root.look ? root.look.surfaceColor : "white"
        }
        Loader {
            id: expFrame
            anchors.fill: parent
            sourceComponent: root.look ? root.look.frame : null
            property bool takesCtx: false
            onLoaded: takesCtx = expCore.opt(item, "ctx") !== undefined
            Binding { target: expFrame.item; property: "ctx"; value: ({ contract: root.contract }); when: expFrame.status === Loader.Ready && expFrame.takesCtx }
        }
        PopoverCore {
            id: expCore
            readonly property var hr: root.expansion ? root.expansion.header : null
            x: root.edge === "left" ? 0 : expPanel.width - width
            y: hr && !root.overlay ? hr.height : 0
            width: root.expWidth
            height: root.expansion && root.expansion.panel ? root.expansion.panel.height - y : 0
            host: root.host
            contract: root.contract
            active: root.expState.phase === "opening" || root.expState.phase === "open"
            padding: root.look ? root.look.padding : 6
            rowSpacing: root.look ? root.look.rowSpacing : 4
            buttonSpacing: root.look ? root.look.buttonSpacing : 4
            frame: null
            contentOpacity: root.overlay ? root.expState.content : 1
            omit: root.look ? root.look.omit : null
            bodyFirst: root.look ? root.look.bodyFirst : null
            header: root.look ? root.look.header : null
            body: root.look ? root.look.body : null
            sectionHeader: root.look ? root.look.sectionHeader : null
            button: root.look ? root.look.button : null
            footer: root.look ? root.look.footer : null
        }
    }

    function info() {
        const pp = expPanel.mapToItem(null, 0, 0);
        return Object.assign({
            mode: "inBar", component: expState.name, phase: expState.phase, progress: expState.progress, fade: expState.fade,
            panel: { x: pp.x, y: pp.y, width: expPanel.width, height: expPanel.height },
            target: expansion ? expansion.panel : null,
            from: expFrom, overlay, row: expState.row, content: expState.content,
            top: expansion && expansion.panel ? expansion.panel.y : 0, side: 0, barWidth, widthLog: expState.widthLog,
            shadow: { ready: expShadow.status === Image.Ready, visible: expShadow.visible, own: expShadow.own, border: expShadow.r }
        }, expCore.info());
    }
}
