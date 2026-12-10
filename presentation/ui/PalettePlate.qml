pragma ComponentBehavior: Bound

import QtQuick
import "tokens.mjs" as K

// Codex Liber IV: the active scheme's colour roles as swatches, each with its name and value.
Grid {
    id: root
    readonly property var tk: Tokens.ok ? Tokens.t : null
    readonly property var col: tk ? tk.color : null
    readonly property var roles: K.ROLES.filter(r => r !== "transparent")
    columns: 4   // token-lint: allow (four swatches a row)
    spacing: tk ? tk.space.dialog.gap : 0

    Repeater {
        model: root.roles
        Rectangle {
            id: card
            required property string modelData
            width: (root.width - root.spacing * (root.columns - 1)) / root.columns
            height: chip.height + meta.implicitHeight + meta.anchors.topMargin + meta.anchors.topMargin
            radius: root.tk ? root.tk.radius.small : 0
            color: root.col ? root.col.recess : "transparent"
            border.width: root.tk ? root.tk.border.hairline : 0
            border.color: root.col ? root.col.line : "transparent"
            Rectangle {
                id: chip
                anchors { left: parent.left; right: parent.right; top: parent.top; margins: card.border.width }
                height: root.tk ? root.tk.space.dialog.fieldHeight : 0
                topLeftRadius: card.radius
                topRightRadius: card.radius
                color: root.col ? root.col[card.modelData] : "transparent"
            }
            Column {
                id: meta
                anchors {
                    left: parent.left; right: parent.right; top: chip.bottom
                    leftMargin: root.tk ? root.tk.space.panel.listPadX : 0
                    topMargin: root.tk ? root.tk.space.panel.titleGap + root.tk.space.panel.titleGap : 0
                }
                BText {
                    role: "mono"; size: "code"; weight: "bold"
                    color: root.col ? root.col.ink : "transparent"
                    text: card.modelData
                }
                BText {
                    role: "mono"; size: "rail"; weight: "regular"
                    color: root.col ? root.col.inkMuted : "transparent"
                    text: root.col ? String(root.col[card.modelData]).toUpperCase() : ""
                }
            }
        }
    }
}
