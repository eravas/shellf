pragma ComponentBehavior: Bound

import QtQuick
import "../common"
import Quickshell
import Quickshell.Wayland

// Plain launcher. Behaviour is LauncherDebug's (type to search; Up/Down, Ctrl+P/N, Tab,
// PageUp/PageDown move; Enter launches; Esc closes; desktop actions are indented secondary
// rows); only the look differs, from the skin's tokens. App icons come from the icon theme
// (or an absolute path in Icon=); a missing icon leaves the space empty.
PanelWindow {
    FrameProbe { name: "launcher" }   // frames rendered, for the idle test (FrameMeter)
    id: win
    required property var contract   // launcher
    required property var skin
    readonly property var t: skin.tokens
    readonly property var d: contract.detail
    readonly property var results: d.results ?? []
    property int sel: 0
    readonly property int rows: t.popover.launcherRows
    readonly property int rowH: t.popover.rowHeight

    implicitWidth: t.popover.launcherWidth
    implicitHeight: col.implicitHeight + 2 * t.spacing.popoverPadding
    exclusionMode: ExclusionMode.Ignore
    color: "transparent"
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
    function iconFor(name) {
        if (!name) return "";
        if (name.startsWith("/")) return "file://" + name;
        return Quickshell.iconPath(name, true);   // "" if the theme has no such icon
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
            console.debug(lcat, `plain launcher: open request → first frame ${Date.now() - win.d.openedAt} ms`);
        }
    }

    Rectangle {
        anchors.fill: parent
        color: win.t.colors.popover
        radius: win.t.radii.popover
        border.width: 1
        border.color: win.t.colors.popoverBorder
    }

    FocusScope {
        anchors.fill: parent
        focus: true
        Keys.onEscapePressed: win.contract.invoke("close", {})

        Column {
            id: col
            x: win.t.spacing.popoverPadding
            y: win.t.spacing.popoverPadding
            width: win.implicitWidth - 2 * win.t.spacing.popoverPadding
            spacing: win.t.spacing.popoverGap

            Rectangle {
                width: col.width
                height: win.t.popover.buttonHeight + 8
                radius: win.t.radii.button
                color: win.t.colors.field
                border.width: 1
                border.color: win.t.colors.focus
                TextInput {
                    id: field
                    anchors.fill: parent
                    anchors.leftMargin: win.t.spacing.buttonPadX
                    anchors.rightMargin: win.t.spacing.buttonPadX
                    verticalAlignment: TextInput.AlignVCenter
                    focus: true
                    clip: true
                    color: win.t.colors.fg
                    selectionColor: win.t.colors.focus
                    font.pixelSize: win.t.type.popoverTitle
                    onTextChanged: win.contract.invoke("query", { text: text })
                    Keys.onPressed: (e) => {
                        const ctrl = e.modifiers & Qt.ControlModifier;
                        if (e.key === Qt.Key_Down || e.key === Qt.Key_Tab || (ctrl && e.key === Qt.Key_N)) { win.move(1); e.accepted = true; }
                        else if (e.key === Qt.Key_Up || e.key === Qt.Key_Backtab || (ctrl && e.key === Qt.Key_P)) { win.move(-1); e.accepted = true; }
                        else if (e.key === Qt.Key_PageDown) { win.move(win.rows); e.accepted = true; }
                        else if (e.key === Qt.Key_PageUp) { win.move(-win.rows); e.accepted = true; }
                        else if (e.key === Qt.Key_Return || e.key === Qt.Key_Enter) { win.launch(win.sel); e.accepted = true; }
                    }
                    Text {
                        anchors.verticalCenter: parent.verticalCenter
                        visible: field.text === ""
                        text: "Search applications"
                        color: win.t.colors.dim
                        font.pixelSize: win.t.type.popoverTitle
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
                    readonly property bool action: modelData.kind === "action"
                    readonly property string iconSrc: win.iconFor(modelData.icon)
                    width: list.width
                    height: win.rowH
                    radius: win.t.radii.button
                    color: index === win.sel ? win.t.colors.button : "transparent"
                    border.width: index === win.sel ? 1 : 0
                    border.color: win.t.colors.focus
                    Row {
                        anchors.verticalCenter: parent.verticalCenter
                        x: (row.action ? win.t.popover.rowIcon + win.t.spacing.popoverGap : 0) + win.t.spacing.buttonGap
                        spacing: win.t.spacing.popoverGap
                        Item {
                            width: row.action ? win.t.popover.rowIcon * 0.75 : win.t.popover.rowIcon
                            height: width
                            anchors.verticalCenter: parent.verticalCenter
                            Image {
                                anchors.fill: parent
                                visible: row.iconSrc !== ""
                                source: row.iconSrc
                                sourceSize: Qt.size(win.t.popover.rowIcon, win.t.popover.rowIcon)
                                asynchronous: true
                                fillMode: Image.PreserveAspectFit
                            }
                        }
                        Column {
                            anchors.verticalCenter: parent.verticalCenter
                            width: list.width - x - 3 * win.t.popover.rowIcon
                            Text {
                                width: parent.width
                                elide: Text.ElideRight
                                textFormat: Text.PlainText
                                text: row.modelData.name
                                color: win.t.colors.fg
                                font.pixelSize: row.action ? win.t.type.popoverBody : win.t.type.label
                            }
                            Text {
                                width: parent.width
                                visible: text !== ""
                                elide: Text.ElideRight
                                textFormat: Text.PlainText
                                text: row.modelData.sub
                                color: win.t.colors.dim
                                font.pixelSize: win.t.type.popoverDim
                            }
                        }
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
                text: win.d.query ? "No match" : "No applications"
                color: win.t.colors.dim
                font.pixelSize: win.t.type.popoverBody
            }
            Text {   // errors, never hidden
                width: col.width
                visible: text !== ""
                text: [win.d.lastError, win.d.filterError].filter(s => s).join("\n")
                color: win.t.colors.critical
                font.pixelSize: win.t.type.popoverDim
                wrapMode: Text.Wrap
                textFormat: Text.PlainText
            }
        }
    }
}
