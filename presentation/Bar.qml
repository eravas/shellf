pragma ComponentBehavior: Bound

import QtQuick
import Quickshell
import Quickshell.Wayland
import "debug"

// One bar on one screen. It only reads the Contract objects it is given.
PanelWindow {
    id: bar
    required property string edge      // "left" | "right" (config has already validated it)
    required property int thickness
    required property var contracts    // list of Contract objects, top to bottom
    required property var modes        // config.presentation

    anchors {
        left: bar.edge === "left"
        right: bar.edge === "right"
        top: true
        bottom: true
    }
    implicitWidth: thickness
    exclusiveZone: thickness
    color: "white"

    WlrLayershell.namespace: "shellf"
    WlrLayershell.layer: WlrLayer.Top
    WlrLayershell.keyboardFocus: WlrKeyboardFocus.None

    // Components whose debug view isn't the generic DebugItem. Each gets `barWindow` too.
    readonly property var debugFiles: ({ tray: "debug/TrayDebug.qml" })

    // The open popover (one per bar): a contract name, or "". Presentation state only.
    property string popoverName: ""
    property real popoverY: 0
    readonly property var popoverContract: contracts.find(c => c.name === popoverName) ?? null

    // Opens `name`'s popover beside its slot; false if this bar has no such component.
    function openPopover(name) {
        const i = contracts.findIndex(c => c.name === name);
        if (i < 0) return false;
        const slotItem = slots.itemAt(i);
        popoverY = slotItem ? slotItem.mapToItem(null, 0, 0).y : 0;
        popoverName = name;
        // Role "open": what a component wants while its popover shows (network: scan).
        const c = contracts[i];
        for (const a of (c.actions ?? []).filter(a => a.role === "open" && a.enabled)) c.invoke(a.id, a.arg);
        return true;
    }
    function togglePopover(name) {
        if (popoverName === name) closePopover();
        else openPopover(name);
    }
    // Closing runs the contract's "dismiss" actions first (a pending power confirm is
    // cancelled, never left armed behind a closed popover; network scanning stops).
    function closePopover() {
        const c = popoverContract;
        popoverName = "";
        for (const d of c ? (c.actions ?? []).filter(a => a.role === "dismiss" && a.enabled) : []) c.invoke(d.id, d.arg);
    }

    DebugPopover {
        host: bar
        contract: bar.popoverContract
        atY: bar.popoverY
    }

    function modeFor(name) {
        return (modes.overrides && modes.overrides[name]) || modes.default || "debug";
    }

    Column {
        anchors.fill: parent
        anchors.topMargin: 4
        spacing: 8

        Repeater {
            id: slots
            model: bar.contracts

            // One slot per component. `real` falls back to debug until a real file exists.
            Loader {
                id: slot
                required property var modelData
                width: bar.thickness
                property string mode: bar.modeFor(modelData.name)
                property bool triedDebug: false

                function load(useDebug) {
                    const own = bar.debugFiles[modelData.name];
                    const file = useDebug || mode === "debug"
                        ? (own ?? "debug/DebugItem.qml")
                        : `real/${modelData.name.charAt(0).toUpperCase()}${modelData.name.slice(1)}.qml`;
                    const props = { contract: modelData, width: bar.thickness };
                    if (own && file === own) props.barWindow = bar;
                    else props.bar = bar;
                    setSource(file, props);
                }

                Component.onCompleted: load(false)
                onModeChanged: load(false)
                onStatusChanged: {
                    if (status !== Loader.Error) return;
                    if (mode !== "debug" && !triedDebug) {
                        console.warn(`shellf: no ${mode} presentation for ${modelData.name}; using debug`);
                        triedDebug = true;
                        load(true);
                    } else if (source.toString().indexOf("debug/DebugItem.qml") < 0) {
                        // A component's own debug view failed: the generic one always works.
                        console.warn(`shellf: ${modelData.name} debug view failed to load; using DebugItem`);
                        setSource("debug/DebugItem.qml", { contract: modelData, width: bar.thickness, bar: bar });
                    }
                }
            }
        }
    }
}
