pragma ComponentBehavior: Bound

import QtQuick
import "ui"

// The Codex: what the clock tile expands into (ExpandedPanel.qml hosts it). This
// holds the keys; the book itself is ui/CodexFolio.qml. Unlike the other panels it has no idle
// timeout: it is meant to be read.
FocusScope {
    id: root
    required property var host      // the bar
    property bool active: false
    readonly property string star: folio.star
    readonly property var prose: folio.prose
    onActiveChanged: if (active) forceActiveFocus()
    Component.onCompleted: if (active) forceActiveFocus()

    Keys.onPressed: (e) => {
        e.accepted = true;
        if (folio.proseKey(e)) return;
        if (e.key === Qt.Key_Escape || e.key === Qt.Key_Q) root.host.closePopover();
        else if (e.key === Qt.Key_Up || e.key === Qt.Key_K) folio.stepChapter(-1);
        else if (e.key === Qt.Key_Down || e.key === Qt.Key_J) folio.stepChapter(1);
        else if (e.key === Qt.Key_Tab || e.key === Qt.Key_Right) e.accepted = folio.stepStar(1);
        else if (e.key === Qt.Key_Backtab || e.key === Qt.Key_Left) e.accepted = folio.stepStar(-1);
        else if (e.key === Qt.Key_Return || e.key === Qt.Key_Enter || e.key === Qt.Key_Space) e.accepted = folio.pickStar();
        else if (e.key >= Qt.Key_1 && e.key < Qt.Key_1 + folio.chapters.length) folio.chapter = folio.chapters[e.key - Qt.Key_1].id;
        else e.accepted = false;
    }

    CodexFolio {
        id: folio
        anchors.fill: parent
        contracts: root.host.byName
        barState: root.host.barState
        barInfo: () => ({ tiles: root.host.restingTiles(), width: root.host.horizontal ? root.host.width : root.host.thickness,
            height: root.host.height, edge: root.host.edge, thickness: root.host.thickness })
        chapter: root.host.codexChapter
        onChapterChanged: root.host.codexChapter = chapter
        onCloseRequested: root.host.closePopover()
    }
}
