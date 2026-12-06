pragma ComponentBehavior: Bound

import QtQuick

// One component region inside Bar.qml: loads either the active skin's view or debug view,
// falls back cleanly on load errors, keeps host properties bound, and reports hidden/length.
Loader {
    id: slot
    required property var bar
    required property string modelData

    readonly property string name: modelData
    readonly property var contract: bar.byName[name]
    readonly property var rect: bar.rectFor(name)
    z: name === bar.expName ? 3 : (item && item.peeking === true ? 2 : 0)
    enabled: bar.expName === ""
    x: bar.edgeX(rect)
    y: rect.y
    width: rect.width
    height: bar.hasOwnRect(name) ? rect.height : undefined
    visible: !hiddenNow
    opacity: bar.expOverlay && bar.expName === name ? bar.expRow : 1
    readonly property bool hiddenNow: !!(item && item.hidden === true)
    property bool takesExpanded: false
    onLoaded: takesExpanded = item.expanded !== undefined
    Binding { target: slot.item; property: "expanded"; value: slot.bar.expName === slot.name; when: slot.status === Loader.Ready && slot.takesExpanded }
    readonly property real lengthNow: !item ? 0 : typeof item.preferredLength === "number" && item.preferredLength >= 0 ? item.preferredLength : item.height
    onHiddenNowChanged: bar.report(name, hiddenNow, lengthNow)
    onLengthNowChanged: bar.report(name, hiddenNow, lengthNow)
    readonly property string mode: bar.modeFor(name)
    readonly property string skinUrl: bar.skinHost.ok ? bar.skinHost.itemUrl(name) : ""
    property bool triedDebug: false

    function load(useDebug) {
        triedDebug = useDebug;
        takesExpanded = false;
        const debugOwn = bar.debugFiles[name];
        const skin = !useDebug && mode === "skin" && skinUrl !== "";
        const file = skin ? skinUrl : (debugOwn ?? "debug/DebugItem.qml");
        const props = { contract, width: rect.width, compact: bar.barState.compact, edge: bar.edge, bar };
        if (skin) props.skin = bar.skinHost.skinData;
        setSource(file, props);
    }
    Binding { target: slot.item; property: "compact"; value: slot.bar.barState.compact; when: slot.status === Loader.Ready }
    Binding { target: slot.item; property: "edge"; value: slot.bar.edge; when: slot.status === Loader.Ready }

    Component.onCompleted: load(false)
    onModeChanged: load(false)
    onSkinUrlChanged: load(false)
    onStatusChanged: {
        if (status === Loader.Ready) bar.report(name, hiddenNow, lengthNow);
        if (status !== Loader.Error) return;
        if (!triedDebug) {
            console.warn(`shellf: ${mode} view of ${name} failed to load; using debug`);
            load(true);
        } else if (source.toString().indexOf("debug/DebugItem.qml") < 0) {
            console.warn(`shellf: ${name} debug view failed to load; using DebugItem`);
            setSource("debug/DebugItem.qml", { contract, width: rect.width, bar: bar, compact: bar.barState.compact, edge: bar.edge });
        }
    }
}
