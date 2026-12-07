pragma ComponentBehavior: Bound

import QtQuick

// One tile slot inside Bar.qml: loads the presentation/ui view for tile.type,
// keeps host properties bound, and reports hidden/length (for non-decor tiles).
Loader {
    id: slot
    required property var bar
    required property var modelData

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
    width: isDecor ? rect.width : bar.horizontal ? (isSystem ? (bar.expTileId === tileId ? rect.width : lengthNow) : implicitWidth) : rect.width
    height: isDecor ? rect.height : bar.horizontal ? rect.height : (isSystem ? (bar.expTileId === tileId ? rect.height : lengthNow) : implicitHeight)
    visible: isDecor ? (bar.horizontal ? rect.width > 0 : rect.height > 0) : !hiddenNow
    opacity: !isSystem && bar.expOverlay && bar.expTileId === tileId ? bar.expRow : 1

    readonly property bool hiddenNow: isDecor ? (bar.horizontal ? rect.width <= 0 : rect.height <= 0) : !!(item && item.hidden === true)
    property bool takesExpanded: false
    onLoaded: takesExpanded = item.expanded !== undefined
    Binding { target: slot.item; property: "expanded"; value: slot.bar.expTileId === slot.tileId; when: slot.status === Loader.Ready && slot.takesExpanded }
    readonly property real lengthNow: isDecor ? (bar.horizontal ? rect.width : rect.height) : !item ? 0 : typeof item.preferredLength === "number" && item.preferredLength >= 0 ? item.preferredLength : (bar.horizontal ? item.width : item.height)
    onHiddenNowChanged: if (!isDecor) bar.report(tileId, hiddenNow, lengthNow)
    onLengthNowChanged: if (!isDecor) bar.report(tileId, hiddenNow, lengthNow)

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
        if (status === Loader.Ready && !isDecor) bar.report(tileId, hiddenNow, lengthNow);
        else if (status === Loader.Error) console.warn(`shellf: view for ${tile.type} (${tileId}) failed to load`);
    }
}
