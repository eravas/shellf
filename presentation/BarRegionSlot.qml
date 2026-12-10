pragma ComponentBehavior: Bound

import QtQuick

// One tile slot inside Bar.qml: loads the presentation/ui view for tile.type,
// keeps host properties bound, and reports hidden/length (for non-decor tiles).
Loader {
    id: slot
    required property var bar
    required property var modelData
    required property int index       // Repeater's; required because modelData is (Qt then injects no context properties)

    readonly property var tile: modelData
    readonly property string tileId: tile.id
    readonly property string name: tile.contract || tile.type
    readonly property var contract: tile.contract !== "" ? (bar.byName[tile.contract] ?? null) : null

    readonly property var viewFiles: ({
        clock: "ui/Clock.qml",
        workspaces: "ui/Workspace.qml",
        windows: "ui/Taskbar.qml",
        storage: "ui/Storage.qml",
        tray: "ui/Tray.qml",
        notifications: "ui/Notifications.qml",
        power: "ui/Power.qml",
        theme: "ui/Theme.qml",
        decor: "ui/Decor.qml",
        system: "ui/SystemTile.qml",
        audio: "ui/SystemTile.qml",
        display: "ui/SystemTile.qml",
        battery: "ui/SystemTile.qml",
        volume: "ui/SystemTile.qml",
        microphone: "ui/SystemTile.qml",
        brightness: "ui/SystemTile.qml",
        network: "ui/SystemTile.qml",
        bluetooth: "ui/SystemTile.qml",
    })
    readonly property string viewFile: viewFiles[tile.type] ?? "ui/Small.qml"
    readonly property bool isDecor: tile.decor === true
    readonly property bool isSystem: viewFile === "ui/SystemTile.qml"

    readonly property var rect: bar.rectFor(tileId)
    z: !isSystem && bar.expTileId === tileId ? 3 : (item && item.peeking === true ? 2 : 0)
    enabled: bar.expName === ""
    x: bar.edgeX(rect)
    y: bar.edgeY(rect)
    readonly property bool hasBudget: !isDecor && (rect.budget ?? 0) > 0
    width: isDecor ? rect.width : bar.horizontal ? (isSystem ? (bar.expTileId === tileId ? rect.width : lengthNow) : hasBudget ? Math.min(implicitWidth, rect.width) : implicitWidth) : rect.width
    height: isDecor ? rect.height : bar.horizontal ? rect.height : (isSystem ? (bar.expTileId === tileId ? rect.height : lengthNow) : hasBudget ? Math.min(implicitHeight, rect.height) : implicitHeight)
    readonly property bool animateIntro: bar.barState && bar.barState.motion !== "off"
    readonly property real offEdgeOffset: bar.thickness + bar.padding
    property real introProgress: (!animateIntro || bar.introReady) ? 1 : 0
    transform: Translate {
        x: slot.bar.horizontal ? 0 : (1 - slot.introProgress) * (slot.bar.edge === "left" ? -slot.offEdgeOffset : slot.offEdgeOffset)
        y: slot.bar.horizontal ? (1 - slot.introProgress) * (slot.bar.edge === "top" ? -slot.offEdgeOffset : slot.offEdgeOffset) : 0
    }
    Connections {
        target: slot.bar
        function onIntroReadyChanged() {
            if (slot.bar.introReady && slot.introProgress < 1) {
                if (slot.animateIntro) introAnim.restart();
                else slot.introProgress = 1;
            }
        }
    }
    SequentialAnimation {
        id: introAnim
        running: false
        PauseAnimation { duration: Math.min(slot.index, 10) * 24 }
        NumberAnimation {
            target: slot
            property: "introProgress"
            from: 0
            to: 1
            duration: (slot.bar.barState && slot.bar.barState.motionTokens) ? slot.bar.barState.motionTokens.collapseMs : 170
            easing.type: (slot.bar.barState && slot.bar.barState.motionTokens) ? Easing.BezierSpline : Easing.OutCubic
            easing.bezierCurve: (slot.bar.barState && slot.bar.barState.motionTokens) ? slot.bar.barState.motionTokens.expandCurve.concat([1, 1]) : []
        }
    }

    visible: isDecor ? (bar.horizontal ? rect.width > 0 : rect.height > 0) : !hiddenNow
    opacity: (!isSystem && bar.expOverlay && bar.expTileId === tileId ? bar.expRow : 1) * introProgress

    readonly property bool hiddenNow: isDecor ? (bar.horizontal ? rect.width <= 0 : rect.height <= 0) : !!(item && item.hidden === true)
    property bool takesExpanded: false
    property bool takesMaxLength: false
    onLoaded: {
        takesExpanded = item.expanded !== undefined;
        takesMaxLength = item.maxLength !== undefined;
    }
    Binding { target: slot.item; property: "expanded"; value: slot.bar.expTileId === slot.tileId; when: slot.status === Loader.Ready && slot.takesExpanded }
    Binding { target: slot.item; property: "maxLength"; value: slot.rect.budget ?? 0; when: slot.status === Loader.Ready && slot.takesMaxLength }
    readonly property real lengthNow: isDecor ? (bar.horizontal ? rect.width : rect.height) : !item ? 0 : typeof item.preferredLength === "number" && item.preferredLength >= 0 ? item.preferredLength : (bar.horizontal ? item.width : item.height)
    // The length the tile is laid out with; what it grows beyond that for a moment (a level row's
    // inline gauge) goes to the bar separately, which pushes the neighbours for it.
    readonly property real restLengthNow: isSystem && item && typeof item.restLength === "number" ? item.restLength : 0
    function laidOutLength() { return isSystem ? restLengthNow : lengthNow; }
    readonly property real inlineExtraNow: !hiddenNow && item && typeof item.inlineExtra === "number" ? item.inlineExtra : 0
    onInlineExtraNowChanged: bar.reportInline(tileId, inlineExtraNow)
    readonly property real minLengthNow: isDecor ? 0 : !item ? 0 : typeof item.minLength === "number" && item.minLength >= 0 ? item.minLength : isSystem ? restLengthNow : lengthNow
    onHiddenNowChanged: if (!isDecor) bar.report(tileId, hiddenNow, laidOutLength(), minLengthNow)
    onLengthNowChanged: if (!isDecor && !isSystem) bar.report(tileId, hiddenNow, lengthNow, minLengthNow)
    onRestLengthNowChanged: if (isSystem) bar.report(tileId, hiddenNow, laidOutLength(), minLengthNow)
    onMinLengthNowChanged: if (!isDecor) bar.report(tileId, hiddenNow, laidOutLength(), minLengthNow)

    Component.onCompleted: {
        const sizeProps = bar.horizontal ? { height: rect.height } : { width: rect.width };
        const baseProps = Object.assign({ tile, compact: bar.barState.compact, edge: bar.edge, bar }, sizeProps);
        const args = isDecor
            ? baseProps
            : isSystem
                ? Object.assign({ contract, contracts: bar.byName }, baseProps)
                : Object.assign({ contract }, baseProps);
        setSource(viewFile, args);
    }
    Binding { target: slot.item; property: "compact"; value: slot.bar.barState.compact; when: slot.status === Loader.Ready }
    Binding { target: slot.item; property: "edge"; value: slot.bar.edge; when: slot.status === Loader.Ready }
    Binding { target: slot.item; property: "contracts"; value: slot.bar.byName; when: slot.status === Loader.Ready && slot.isSystem }
    Binding { target: slot.item; property: "expandedItem"; value: slot.bar.expTileId === slot.tileId ? slot.bar.expName : ""; when: slot.status === Loader.Ready && slot.isSystem }
    Binding { target: slot.item; property: "expandDelta"; value: slot.bar.expTileId === slot.tileId ? Math.max(0, (slot.bar.horizontal ? slot.rect.width : slot.rect.height) - slot.lengthNow) : 0; when: slot.status === Loader.Ready && slot.isSystem }
    Binding { target: slot.item; property: "expandedRowOpacity"; value: slot.bar.expOverlay ? slot.bar.expRow : 1; when: slot.status === Loader.Ready && slot.isSystem }

    onStatusChanged: {
        if (status === Loader.Ready && !isDecor) bar.report(tileId, hiddenNow, laidOutLength(), minLengthNow);
        else if (status === Loader.Error) console.warn(`shellf: view for ${tile.type} (${tileId}) failed to load`);
    }
}
