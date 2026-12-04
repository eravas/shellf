pragma ComponentBehavior: Bound

import QtQuick
import "common"
import Quickshell
import Quickshell.Wayland

// The host of the skin's `background` surface: one PanelWindow per screen on the Background
// layer, anchored to every edge, ignoring exclusive zones (it lies under the bar too). It
// exists only while the active skin provides `background`; with any other skin there is no
// surface at all, so an external wallpaper (hyprpaper, swaybg) is left alone.
// The view (files.background) is loaded by URL with: screen, barState (edge, thickness,
// compact), transitions (the hooks), skin (its data, or null) and options (the manifest's).
Scope {
    id: root
    required property var skinHost
    required property var barState
    required property var transitions

    readonly property bool wanted: skinHost.provides("background")
    readonly property string url: wanted ? skinHost.fileUrl("background") : ""
    readonly property int count: windows.instances.length

    Variants {
        id: windows
        model: root.wanted ? Quickshell.screens : []

        PanelWindow {

            FrameProbe { name: "background" }   // frames rendered, for the idle test (FrameMeter)
            id: win
            required property var modelData
            screen: modelData
            anchors {
                left: true
                right: true
                top: true
                bottom: true
            }
            exclusionMode: ExclusionMode.Ignore
            color: "transparent"
            WlrLayershell.namespace: "shellf-background"
            WlrLayershell.layer: WlrLayer.Background
            WlrLayershell.keyboardFocus: WlrKeyboardFocus.None

            Loader {
                id: view
                anchors.fill: parent
                // Follows the URL rather than reading it once: the window can be created (the
                // Variants model changed) before `url` has caught up with the same change.
                readonly property string url: root.url
                onUrlChanged: load()
                Component.onCompleted: load()
                function load() {
                    if (url === "") { setSource(""); return; }
                    setSource(url, { screen: win.modelData, barState: root.barState, transitions: root.transitions,
                        skin: root.skinHost.skinData, options: root.skinHost.manifest ? root.skinHost.manifest.options : ({}) });
                }
                onStatusChanged: if (status === Loader.Error) console.warn(`shellf background: ${url} failed to load`)
            }
        }
    }
}
