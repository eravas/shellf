pragma ComponentBehavior: Bound

import QtQuick
import Quickshell
import Quickshell.Wayland
import "debug"
import "plain"
import "common/popover.mjs" as P

// One bar on one screen. It only reads the Contract objects it is given.
PanelWindow {
    id: bar
    required property string edge      // "left" | "right" (config has already validated it)
    required property int thickness
    required property var contracts    // list of Contract objects, top to bottom
    required property var modes        // config.presentation
    required property var skin         // plain/Skin.qml: tokens, icons, ok
    // Harness-only (SHELLF_TEST_POPOVER_PLACEMENT): the plain popover's placement, to test
    // "expandFromAnchor" before a skin uses it. "" = the look's own choice.
    property string popoverPlacementOverride: ""

    anchors {
        left: bar.edge === "left"
        right: bar.edge === "right"
        top: true
        bottom: true
    }
    implicitWidth: thickness
    exclusiveZone: thickness
    // The bar's own surface follows the default mode; a component in another mode draws its
    // own background where it needs one (DebugItem does, so debug stays readable anywhere).
    readonly property bool plainBar: (modes.default || "debug") === "plain" && skin.ok
    color: plainBar ? skin.tokens.colors.bar : "white"

    WlrLayershell.namespace: "shellf"
    WlrLayershell.layer: WlrLayer.Top
    WlrLayershell.keyboardFocus: WlrKeyboardFocus.None

    // Components whose view isn't the generic item of their mode. Each gets `barWindow` too.
    readonly property var debugFiles: ({ tray: "debug/TrayDebug.qml", storage: "debug/StorageDebug.qml" })
    readonly property var plainFiles: ({ tray: "plain/TrayPlain.qml", storage: "plain/StoragePlain.qml" })

    // The open popover (one per bar): a contract name, or "". Presentation state only.
    property string popoverName: ""
    property var popoverAnchor: null   // the item's rect in output coordinates (popover.mjs)
    readonly property var popoverContract: contracts.find(c => c.name === popoverName) ?? null

    // Opens `name`'s popover at its slot; false if this bar has no such component. Clicks
    // and IPC both come here. A slot the skin hides anchors at the top of the item column.
    function openPopover(name) {
        const i = contracts.findIndex(c => c.name === name);
        if (i < 0) return false;
        const s = slots.itemAt(i);
        const p = s ? s.mapToItem(null, 0, 0) : null;
        popoverAnchor = P.anchorRect(edge, screen ? screen.width : 0, thickness,
            s ? { x: p.x, y: p.y, width: s.width, height: s.height, visible: s.visible } : null, column.y);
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

    // One popover window per style; the open component's mode picks which one shows it.
    DebugPopover {
        id: debugPopover
        host: bar
        contract: bar.popoverContract && bar.modeFor(bar.popoverName) !== "plain" ? bar.popoverContract : null
        anchorRect: bar.popoverAnchor
    }
    LazyLoader {
        id: plainPopover
        active: bar.skin.ok
        PlainPopover {
            host: bar
            skin: bar.skin
            contract: bar.popoverContract && bar.modeFor(bar.popoverName) === "plain" ? bar.popoverContract : null
            anchorRect: bar.popoverAnchor
            placementOverride: bar.popoverPlacementOverride
        }
    }
    // The open popover's geometry and focus, for the dump ({} when none is shown).
    function popoverInfo() {
        const plainPop = plainPopover.active ? plainPopover.item as PlainPopover : null;
        const w = debugPopover.visible ? debugPopover : plainPop && plainPop.visible ? plainPop : null;
        return w ? w.info() : {};
    }

    // A click outside the open popover closes it and goes no further. While a popover is
    // open, a transparent surface covers this screen under it: layer Top, below the
    // popover's Overlay (notification popups and the polkit dialog are Overlay too, so they
    // stay clickable). It takes the press, so the window underneath never sees it. It
    // exists only while a popover is open. Other screens are not covered.
    LazyLoader {
        active: bar.popoverName !== ""
        PanelWindow {
            screen: bar.screen
            anchors {
                left: true
                right: true
                top: true
                bottom: true
            }
            exclusionMode: ExclusionMode.Ignore
            color: "transparent"
            WlrLayershell.namespace: "shellf-dismiss"
            WlrLayershell.layer: WlrLayer.Top
            WlrLayershell.keyboardFocus: WlrKeyboardFocus.None
            MouseArea {
                anchors.fill: parent
                acceptedButtons: Qt.AllButtons
                onPressed: bar.closePopover()
            }
        }
    }

    // `plain` needs a usable skin; without one it is debug (debug stays the fallback).
    function modeFor(name) {
        const m = (modes.overrides && modes.overrides[name]) || modes.default || "debug";
        return m === "plain" && !skin.ok ? "debug" : m;
    }

    Column {
        id: column
        anchors.fill: parent
        anchors.topMargin: bar.plainBar ? bar.skin.tokens.spacing.barPadding : 4
        spacing: bar.plainBar ? bar.skin.tokens.spacing.itemGap : 8

        Repeater {
            id: slots
            model: bar.contracts

            // One slot per component. `real` falls back to debug until a real file exists.
            Loader {
                id: slot
                required property var modelData
                width: bar.thickness
                // An item the skin hides (battery absent, storage empty) takes no room.
                visible: !(item && item.hiddenBySkin === true)
                property string mode: bar.modeFor(modelData.name)
                property bool triedDebug: false

                function load(useDebug) {
                    const debugOwn = bar.debugFiles[modelData.name];
                    const plainOwn = bar.plainFiles[modelData.name];
                    const file = useDebug || mode === "debug" ? (debugOwn ?? "debug/DebugItem.qml")
                        : mode === "plain" ? (plainOwn ?? "plain/PlainItem.qml")
                        : `real/${modelData.name.charAt(0).toUpperCase()}${modelData.name.slice(1)}.qml`;
                    const props = { contract: modelData, width: bar.thickness };
                    if (file === debugOwn || file === plainOwn) props.barWindow = bar;
                    else props.bar = bar;
                    if (file.startsWith("plain/")) props.skin = bar.skin;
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
