pragma ComponentBehavior: Bound

import QtQuick
import "common"
import "ui"
import Quickshell
import Quickshell.Wayland

// Fullscreen Grimoire Codex overlay (`qs ipc call shellf codex [chapter]`).
// LazyLoader ensures zero surfaces, timers, or bindings exist when closed.
Scope {
    id: root
    property bool open: false
    property string chapter: "aether"
    property var contracts: null
    property var barState: null
    property var screen: null
    property var barInfo: null
    property string star: ""   // what the keyboard has selected on chapter I's or II's plate (dump)

    function snapshot() {
        return { open, chapter, star };
    }

    LazyLoader {
        active: root.open
        PanelWindow {
            id: win
            FrameProbe { name: "codex" }
            screen: root.screen

            anchors {
                top: true
                bottom: true
                left: true
                right: true
            }
            exclusionMode: ExclusionMode.Ignore
            color: "transparent"
            WlrLayershell.namespace: "shellf-codex"
            WlrLayershell.layer: WlrLayer.Overlay
            WlrLayershell.keyboardFocus: WlrKeyboardFocus.Exclusive

            FocusScope {
                anchors.fill: parent
                focus: true
                Component.onCompleted: forceActiveFocus()
                Keys.onPressed: (e) => {
                    if (e.key === Qt.Key_Escape || e.key === Qt.Key_Q) {
                        root.open = false;
                        e.accepted = true;
                    } else if (e.key === Qt.Key_Up || e.key === Qt.Key_K) {
                        folio.stepChapter(-1);
                        e.accepted = true;
                    } else if (e.key === Qt.Key_Down || e.key === Qt.Key_J) {
                        folio.stepChapter(1);
                        e.accepted = true;
                    } else if (e.key === Qt.Key_Tab || e.key === Qt.Key_Right) {
                        e.accepted = folio.stepStar(1);
                    } else if (e.key === Qt.Key_Backtab || e.key === Qt.Key_Left) {
                        e.accepted = folio.stepStar(-1);
                    } else if (e.key === Qt.Key_Return || e.key === Qt.Key_Enter || e.key === Qt.Key_Space) {
                        e.accepted = folio.pickStar();
                    } else if (e.key >= Qt.Key_1 && e.key <= Qt.Key_6) {
                        const idx = e.key - Qt.Key_1;
                        if (folio.chapters[idx]) root.chapter = folio.chapters[idx].id;
                        e.accepted = true;
                    }
                }

                CodexFolio {
                    id: folio
                    anchors.fill: parent
                    contracts: root.contracts
                    barState: root.barState
                    barInfo: root.barInfo
                    onStarChanged: root.star = star
                    chapter: root.chapter
                    onChapterChanged: root.chapter = chapter
                    onCloseRequested: root.open = false
                }
            }
        }
    }
}
