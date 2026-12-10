pragma ComponentBehavior: Bound

import QtQuick
import Quickshell
import Quickshell.Wayland
import "popover.mjs" as P

// A popover on its own layer surface: the host for PopoverCore (the behaviour), for any
// Contract and any look. A look (debug/DebugPopover.qml, plain/PlainPopover.qml) derives
// from it and gives its geometry numbers, its surface colour and its parts as delegates,
// which this passes to the core unchanged (see PopoverCore.qml for the keys and delegates).
// The surface: Overlay, exclusive zone 0 (beside the bar's zone), the look's gap from the
// bar, top at the opened item's top clamped to the output; keyboard Exclusive while shown.
// Skins that expand modules in the bar's own window (Stage 10c, "expansion": "inBar") host
// the core there instead (Bar.qml).
PanelWindow {
    FrameProbe { name: "popover" }   // frames rendered, for the idle test (FrameMeter)
    id: pop
    required property var host      // the Bar: edge, screen, closePopover()
    property var contract: null
    property var anchorRect: null   // the opened item's rect in output coordinates (Bar.qml)

    // The look supplies all of these: common/ has no colours or sizes of its own.
    required property real popWidth
    required property real padding       // inside the frame, around the content
    required property real edgeGap       // the gap between the bar and the popover
    required property real rowSpacing    // between header, body, buttons and footer
    required property real buttonSpacing
    required property color surfaceColor
    property Component frame: null
    property var omit: null          // Stage 10e: see PopoverCore
    property var extra: null         // function(contract) → more actions, each with run()
    property var bodyFirst: null
    property var panelWidth: null    // optional function(contract, maxWidth) -> number | null
    required property Component header
    required property Component body
    required property Component sectionHeader
    required property Component button
    required property Component footer

    readonly property real outH: screen ? screen.height : 768
    readonly property var at: P.place(anchorRect, implicitHeight, outH, edgeGap)

    visible: contract !== null
    screen: host.screen
    anchors {
        left: host.edge === "left"
        right: host.edge === "right"
        top: true
    }
    margins.top: at.top
    margins.left: host.edge === "left" ? at.side : 0
    margins.right: host.edge === "right" ? at.side : 0
    implicitWidth: popWidth
    implicitHeight: P.fitHeight(core.implicitHeight - 2 * padding, padding, outH)
    exclusionMode: ExclusionMode.Normal
    exclusiveZone: 0
    color: surfaceColor

    WlrLayershell.namespace: "shellf-popover"
    WlrLayershell.layer: WlrLayer.Overlay
    WlrLayershell.keyboardFocus: WlrKeyboardFocus.Exclusive

    // For the dump (tests, debugging): where it is, and the core's focus and scroll.
    function info() {
        return Object.assign({ mode: "popover", anchor: anchorRect, top: at.top, side: at.side, width: implicitWidth, height: implicitHeight }, core.info());
    }

    PopoverCore {
        id: core
        // The implicit size, not the window's: the window's own size changes only once the
        // compositor has configured it, and a reveal on the new content must already use the
        // new height (sized from the window, a tall popover after a short one opened scrolled).
        width: pop.implicitWidth
        height: pop.implicitHeight
        host: pop.host
        contract: pop.contract
        active: pop.visible
        padding: pop.padding
        rowSpacing: pop.rowSpacing
        buttonSpacing: pop.buttonSpacing
        frame: pop.frame
        omit: pop.omit
        extra: pop.extra
        bodyFirst: pop.bodyFirst
        header: pop.header
        body: pop.body
        sectionHeader: pop.sectionHeader
        button: pop.button
        footer: pop.footer
    }
}
