pragma ComponentBehavior: Bound

import QtQuick
import Quickshell
import Quickshell.Wayland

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

    function modeFor(name) {
        return (modes.overrides && modes.overrides[name]) || modes.default || "debug";
    }

    Column {
        anchors.fill: parent
        anchors.topMargin: 4
        spacing: 8

        Repeater {
            model: bar.contracts

            // One slot per component. `real` falls back to debug until a real file exists.
            Loader {
                id: slot
                required property var modelData
                width: bar.thickness
                property string mode: bar.modeFor(modelData.name)

                function load(useDebug) {
                    const file = useDebug || mode === "debug"
                        ? "debug/DebugItem.qml"
                        : `real/${modelData.name.charAt(0).toUpperCase()}${modelData.name.slice(1)}.qml`;
                    setSource(file, { contract: modelData, width: bar.thickness });
                }

                Component.onCompleted: load(false)
                onModeChanged: load(false)
                onStatusChanged: {
                    if (status === Loader.Error && mode !== "debug") {
                        console.warn(`shellf: no ${mode} presentation for ${modelData.name}; using debug`);
                        load(true);
                    }
                }
            }
        }
    }
}
