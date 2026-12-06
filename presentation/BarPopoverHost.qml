pragma ComponentBehavior: Bound

import QtQuick
import Quickshell
import "debug"

// Floating popover window loader (skin popover or DebugPopover fallback) + DismissSurface
// outside-click catcher for Bar.qml. In-bar expansion stays inside ExpandedPanel on the bar.
Scope {
    id: root
    required property var bar
    required property var screen
    required property var skinHost
    required property string popoverName
    required property var popoverContract
    required property var popoverAnchor
    required property string expName

    readonly property alias debugPopover: debugPopoverLoader.item
    readonly property bool wantDebugPopover: (popoverContract !== null && !bar.inBarFor(popoverName) && (bar.modeFor(popoverName) !== "skin" || !skinPopover))
        || (expName !== "" && !skinPopover)
    property bool debugPopoverLoaded: false
    onWantDebugPopoverChanged: if (wantDebugPopover) debugPopoverLoaded = true
    Component.onCompleted: if (wantDebugPopover) debugPopoverLoaded = true

    Loader {
        id: debugPopoverLoader
        active: root.debugPopoverLoaded
        sourceComponent: DebugPopover {
            host: root.bar
            contract: root.popoverContract && !root.bar.inBarFor(root.popoverName) && (root.bar.modeFor(root.popoverName) !== "skin" || !root.skinPopover) ? root.popoverContract : null
            anchorRect: root.popoverAnchor
        }
    }

    property var skinPopover: null
    readonly property string skinPopoverUrl: skinHost.ok ? skinHost.fileUrl("popover") : ""
    onSkinPopoverUrlChanged: rebuildSkinPopover()
    function rebuildSkinPopover() {
        if (skinPopover) skinPopover.destroy();
        skinPopover = null;
        if (skinPopoverUrl === "") return;
        const c = Qt.createComponent(skinPopoverUrl);
        const o = c.status === Component.Ready ? c.createObject(root.bar, { host: root.bar, skin: skinHost.skinData }) : null;
        if (!o) { console.warn(`shellf bar: the skin's popover failed: ${c.errorString()}`); c.destroy(); return; }
        c.destroy();
        o.contract = Qt.binding(() => root.popoverContract && root.bar.modeFor(root.popoverName) === "skin" && !root.bar.inBarFor(root.popoverName) ? root.popoverContract : null);
        o.anchorRect = Qt.binding(() => root.popoverAnchor);
        skinPopover = o;
    }

    function windowInfo() {
        const w = debugPopover && debugPopover.visible ? debugPopover : skinPopover && skinPopover.visible ? skinPopover : null;
        return w ? w.info() : null;
    }

    DismissSurface {
        readonly property bool inBarMode: root.bar.inBarFor(root.popoverName)
        active: root.popoverName !== "" && (!inBarMode || Quickshell.screens.length > 1)
        screen: root.screen
        excludeScreen: inBarMode ? root.screen : null
        probeName: "dismiss"
        onDismissed: root.bar.closePopover()
    }
}
