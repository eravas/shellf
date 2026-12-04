pragma ComponentBehavior: Bound

import QtQuick
import "common"
import Quickshell
import Quickshell.Wayland
import "modes.mjs" as M

// The launcher, on `screen`, while its contract is open; nothing exists otherwise (no
// surface, no timers at rest). Host (Stage 10d): this file keeps the window, the query field
// (common/QueryField, drawn over the view's `querySlot`), the selection and every key:
//   type: search      Up/Down, Ctrl+P/N, Tab/Shift+Tab: move      PageUp/PageDown: a page
//   Enter: launch the selected entry      Esc: close      a new query: back to the top
// The view is the skin's `launcher` file (SkinHost.windows.launcher: the active skin's, else
// plain's), or debug/LauncherDebug.qml when presentation config says debug for "launcher".
// View API (root Item; its implicit size is the window's):
//   contract  state, label, detail (results, query, count, lastError, filterError); no invoke
//   skin      the skin's data object (null for debug)
//   ui        selected (index into detail.results), empty (no query typed), fieldFocused
//   handle    launch(index): a click on a row
//   querySlot, queryStyle   (the view sets them) where the field goes, and its style
//   pageRows  (the view may set it) rows per PageUp/PageDown; default 10
// The view keeps the selected row in view (its list is its own).
// An outside click closes it, as with popovers: a transparent surface on layer Top covers
// the screen under the launcher (Overlay) and takes the press, so the window underneath
// never sees it. Notification popups and the polkit dialog are Overlay too, so they stay
// clickable.
Scope {
    id: root
    required property var contract   // launcher
    required property var modes      // config.presentation
    required property var skinHost
    property var screen: null

    readonly property bool open: contract.state === "open"
    readonly property string mode: M.modeFor(modes, "launcher", (skinHost.windows.launcher?.skin ?? "debug") !== "debug")
    property var lastView: ({ view: "", reason: "" })

    QtObject {
        id: facade
        readonly property string name: "launcher"
        readonly property string state: root.contract.state
        readonly property string level: root.contract.level
        readonly property string label: root.contract.label
        readonly property var detail: root.contract.detail
    }

    LazyLoader {
        active: root.open
        PanelWindow {
            FrameProbe { name: "launcher-dismiss" }   // frames rendered, for the idle test (FrameMeter)
            screen: root.screen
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
                onPressed: root.contract.invoke("close", {})
            }
        }
    }
    LazyLoader {
        active: root.open
        PanelWindow {
            id: win
            FrameProbe { name: "launcher" }   // frames rendered, for the idle test (FrameMeter)
            screen: root.screen
            implicitWidth: Math.max(1, sv.implicitWidth)
            implicitHeight: Math.max(1, sv.implicitHeight)
            exclusionMode: ExclusionMode.Ignore
            color: "transparent"
            WlrLayershell.namespace: "shellf-launcher"
            WlrLayershell.layer: WlrLayer.Overlay
            WlrLayershell.keyboardFocus: WlrKeyboardFocus.Exclusive

            readonly property var d: root.contract.detail
            readonly property var results: d.results ?? []
            readonly property int pageRows: sv.view && sv.view.pageRows !== undefined ? sv.view.pageRows : 10

            QtObject {
                id: ui
                property int selected: 0
                readonly property bool empty: field.empty
                readonly property bool fieldFocused: field.activeFocus
            }
            QtObject {
                id: handle
                function launch(i) { win.launch(i); }
            }

            function move(by) {
                if (results.length === 0) return;
                ui.selected = Math.max(0, Math.min(results.length - 1, ui.selected + by));
            }
            function launch(i) {
                const r = results[i];
                if (r) root.contract.invoke("launch", r.kind === "action" ? { id: r.id, action: r.action } : { id: r.id });
            }
            // A new query starts at the top. The contract re-derives (a new results array) on
            // any launcher change, so the selection follows the query, and is only clamped
            // otherwise.
            readonly property string query: d.query ?? ""
            onQueryChanged: ui.selected = 0
            onResultsChanged: if (ui.selected >= results.length) ui.selected = Math.max(0, results.length - 1)
            Component.onCompleted: field.forceActiveFocus()

            // Open latency, logged once per window (debug category, off by default):
            //   qs ... --log-rules "shellf.launcher.debug=true"
            LoggingCategory { id: lcat; name: "shellf.launcher"; defaultLogLevel: LoggingCategory.Info }
            property bool measured: false
            Connections {
                target: sv.Window.window
                function onFrameSwapped() {
                    if (win.measured || !sv.view) return;
                    win.measured = true;
                    console.debug(lcat, `${sv.loaded} launcher: open request → first frame ${Date.now() - win.d.openedAt} ms`);
                }
            }

            SurfaceView {
                id: sv
                anchors.fill: parent
                entry: root.skinHost.windows.launcher ?? null
                mode: root.mode
                debugUrl: Qt.resolvedUrl("debug/LauncherDebug.qml")
                props: ({ contract: facade, ui, handle })
                onLoadedChanged: root.lastView = { view: loaded, reason }
                onReasonChanged: root.lastView = { view: loaded, reason }
            }

            QueryField {
                id: field
                slot: sv.view ? sv.view.querySlot ?? null : null
                style: sv.view ? sv.view.queryStyle ?? ({}) : ({})
                onTextChanged: root.contract.invoke("query", { text: text })
                onEscaped: root.contract.invoke("close", {})
                onPressedKey: (e) => {
                    const ctrl = e.modifiers & Qt.ControlModifier;
                    if (e.key === Qt.Key_Down || e.key === Qt.Key_Tab || (ctrl && e.key === Qt.Key_N)) win.move(1);
                    else if (e.key === Qt.Key_Up || e.key === Qt.Key_Backtab || (ctrl && e.key === Qt.Key_P)) win.move(-1);
                    else if (e.key === Qt.Key_PageDown) win.move(win.pageRows);
                    else if (e.key === Qt.Key_PageUp) win.move(-win.pageRows);
                    else if (e.key === Qt.Key_Return || e.key === Qt.Key_Enter) win.launch(ui.selected);
                    else return;
                    e.accepted = true;
                }
            }
        }
    }

    function snapshot() { return { open, mode, view: lastView.view, reason: lastView.reason }; }
}
