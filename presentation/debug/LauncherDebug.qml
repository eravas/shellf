pragma ComponentBehavior: Bound

import QtQuick
import "../common"
import Quickshell
import Quickshell.Wayland

// Debug launcher: plain text rows, everything from the launcher contract. Shown while the
// contract is open (LauncherWindow.qml decides). It takes the keyboard (Exclusive); the
// search field keeps the focus:
//   type: search      Up/Down, Ctrl+P/N, Shift+Tab/Tab: move      PageUp/PageDown: a page
//   Enter: launch the selected entry      Esc: close
// Desktop actions are secondary rows ("↳ action (App)").
PanelWindow {
    FrameProbe { name: "launcher" }   // frames rendered, for the idle test (FrameMeter)
    id: win
    required property var contract   // launcher
    readonly property var d: contract.detail
    readonly property var results: d.results ?? []
    property int sel: 0
    readonly property int rows: 12
    readonly property int rowH: 24

    implicitWidth: 560
    implicitHeight: col.implicitHeight + 16
    exclusionMode: ExclusionMode.Ignore
    color: "white"
    WlrLayershell.namespace: "shellf-launcher"
    WlrLayershell.layer: WlrLayer.Overlay
    WlrLayershell.keyboardFocus: WlrKeyboardFocus.Exclusive

    function move(by) {
        if (results.length === 0) return;
        sel = Math.max(0, Math.min(results.length - 1, sel + by));
        list.positionViewAtIndex(sel, ListView.Contain);
    }
    function launch(i) {
        const r = results[i];
        if (r) contract.invoke("launch", r.kind === "action" ? { id: r.id, action: r.action } : { id: r.id });
    }
    // A new query starts at the top. The contract re-derives (a new results array) on any
    // launcher change, so the selection follows the query, and is only clamped otherwise.
    readonly property string query: d.query ?? ""
    onQueryChanged: sel = 0
    onResultsChanged: if (sel >= results.length) sel = Math.max(0, results.length - 1)
    Component.onCompleted: field.forceActiveFocus()

    // Open latency, logged once per window (debug category, off by default):
    //   qs ... --log-rules "shellf.launcher.debug=true"
    LoggingCategory { id: lcat; name: "shellf.launcher"; defaultLogLevel: LoggingCategory.Info }
    property bool measured: false
    Connections {
        target: col.Window.window
        function onFrameSwapped() {
            if (win.measured) return;
            win.measured = true;
            console.debug(lcat, `debug launcher: open request → first frame ${Date.now() - win.d.openedAt} ms`);
        }
    }

    Rectangle {
        anchors.fill: parent
        color: "transparent"
        border.width: 2
        border.color: "black"
    }

    FocusScope {
        anchors.fill: parent
        focus: true
        Keys.onEscapePressed: win.contract.invoke("close", {})

        Column {
            id: col
            x: 8
            y: 8
            width: win.implicitWidth - 16
            spacing: 4

            Rectangle {
                width: col.width
                height: 30
                border.width: 2
                border.color: "black"
                TextInput {
                    id: field
                    anchors.fill: parent
                    anchors.margins: 6
                    focus: true
                    font.pixelSize: 15
                    clip: true
                    onTextChanged: win.contract.invoke("query", { text: text })
                    Keys.onPressed: (e) => {
                        const ctrl = e.modifiers & Qt.ControlModifier;
                        if (e.key === Qt.Key_Down || e.key === Qt.Key_Tab || (ctrl && e.key === Qt.Key_N)) { win.move(1); e.accepted = true; }
                        else if (e.key === Qt.Key_Up || e.key === Qt.Key_Backtab || (ctrl && e.key === Qt.Key_P)) { win.move(-1); e.accepted = true; }
                        else if (e.key === Qt.Key_PageDown) { win.move(win.rows); e.accepted = true; }
                        else if (e.key === Qt.Key_PageUp) { win.move(-win.rows); e.accepted = true; }
                        else if (e.key === Qt.Key_Return || e.key === Qt.Key_Enter) { win.launch(win.sel); e.accepted = true; }
                    }
                }
            }
            ListView {
                id: list
                width: col.width
                height: Math.min(win.results.length, win.rows) * win.rowH
                clip: true
                boundsBehavior: Flickable.StopAtBounds
                model: win.results
                currentIndex: win.sel
                delegate: Rectangle {
                    id: row
                    required property var modelData
                    required property int index
                    width: list.width
                    height: win.rowH
                    color: index === win.sel ? "black" : "white"
                    Text {
                        anchors.verticalCenter: parent.verticalCenter
                        x: row.modelData.kind === "action" ? 24 : 4
                        width: parent.width - x - 4
                        elide: Text.ElideRight
                        textFormat: Text.PlainText
                        text: row.modelData.kind === "action" ? `↳ ${row.modelData.name}  (${row.modelData.sub})`
                            : row.modelData.name + (row.modelData.sub ? `  — ${row.modelData.sub}` : "")
                        color: row.index === win.sel ? "white" : "black"
                        font.pixelSize: 13
                    }
                    MouseArea {
                        anchors.fill: parent
                        onClicked: win.launch(row.index)
                    }
                }
            }
            Text {
                width: col.width
                visible: win.results.length === 0
                text: win.d.query ? "no match" : "no applications"
                font.pixelSize: 12
                opacity: 0.6
            }
            Text {   // errors, never hidden
                width: col.width
                visible: text !== ""
                text: [win.d.lastError, win.d.filterError].filter(s => s).join("\n")
                color: "#b00000"
                font.pixelSize: 11
                wrapMode: Text.Wrap
            }
            Text {
                width: col.width
                text: `${win.d.count} apps · Enter launches · Esc closes`
                font.pixelSize: 10
                opacity: 0.6
            }
        }
    }
}
