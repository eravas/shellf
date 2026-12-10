import QtQuick

// Codex Liber I, the right page: last month above, next month below (this one is on the left page).
Column {
    id: root
    property string iso: ""
    property var colors: null
    readonly property var sp: Tokens.ok ? Tokens.t.space.codex : null
    spacing: sp ? sp.monthGap : 0
    Calendar { width: parent.width; iso: root.iso; offset: -1; showDate: false; colors: root.colors; rowHeight: root.sp ? root.sp.sideRow : 0 }
    Calendar { width: parent.width; iso: root.iso; offset: 1; showDate: false; colors: root.colors; rowHeight: root.sp ? root.sp.sideRow : 0 }
}
