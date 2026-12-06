import QtQuick
import QtQuick.Effects
import Quickshell
import "skin.mjs" as S

// Plain view of any Contract. What it shows comes from skin data (skins/plain/icons.json
// through skin.mjs): which freedesktop symbolic icon, which tint, which text. Sizes and
// colors come from the token file. If the theme lacks the icon, it shows the label.
// Input is the debug item's, driven by action roles: left click runs "primary" or opens the
// popover, right click opens it, the wheel runs "up"/"down".
Item {
    id: root
    required property var contract
    // Host → view (Bar.qml, the region protocol): set and kept current by the host.
    property bool compact: false
    property string edge: "left"
    property var bar: null
    required property var skin

    readonly property var t: (skin && skin.tokens) || S.EMPTY_TOKENS
    readonly property var p: S.present((skin && skin.icons ? skin.icons[contract.name] : null), {
        state: contract.state, level: contract.level, label: contract.label, detail: contract.detail })
    readonly property bool hasIcon: p.icon !== "" && Quickshell.hasThemeIcon(p.icon)
    readonly property color tint: t.colors[p.color] ?? t.colors.fg
    // A missing icon falls back to the label, even where the skin asked for no text.
    readonly property string text: hasIcon ? p.text : (p.text || contract.label)

    // View → host (the region protocol): read by Bar's region instead of `visible`, which is
    // effective visibility and so depends on the region itself: once false it never comes back.
    readonly property bool hidden: p.hidden
    visible: !hidden
    implicitHeight: col.implicitHeight

    function roleAction(role) {
        return (root.contract.actions ?? []).find(a => a.role === role && a.enabled) ?? null;
    }

    Column {
        id: col
        width: root.width
        spacing: root.t.spacing.labelGap

        Item {
            visible: root.hasIcon
            width: root.width
            height: root.t.icon.bar
            Image {
                id: img
                anchors.centerIn: parent
                width: root.t.icon.bar
                height: root.t.icon.bar
                sourceSize: Qt.size(root.t.icon.bar, root.t.icon.bar)
                source: root.hasIcon ? Quickshell.iconPath(root.p.icon) : ""
                visible: false
            }
            // Symbolic icons are drawn near-black; brightness to white, then colorize to the
            // token color. A static effect: it renders once per change, nothing runs at rest.
            MultiEffect {
                anchors.fill: img
                source: img
                brightness: 1.0
                colorization: 1.0
                colorizationColor: root.tint
            }
        }
        Text {
            visible: text !== ""
            width: root.width
            horizontalAlignment: Text.AlignHCenter
            text: root.text
            textFormat: Text.PlainText
            color: root.tint
            font.pixelSize: root.p.style === "time" ? root.t.type.time : root.p.style === "workspace" ? root.t.type.workspace : root.t.type.label
            font.bold: true
            wrapMode: Text.WrapAnywhere
            maximumLineCount: 2
            elide: Text.ElideRight
        }
        Text {
            visible: root.p.sub !== ""
            width: root.width
            horizontalAlignment: Text.AlignHCenter
            text: root.p.sub
            textFormat: Text.PlainText
            color: root.t.colors.dim
            font.pixelSize: root.t.type.date
            wrapMode: Text.WordWrap
        }
    }

    MouseArea {
        anchors.fill: parent
        enabled: root.bar !== null
        acceptedButtons: Qt.LeftButton | Qt.RightButton
        property real notches: 0

        onClicked: (m) => {
            const a = root.roleAction("primary");
            if (m.button === Qt.LeftButton && a) root.contract.invoke(a.id, a.arg);
            else root.bar.togglePopover(root.contract.name);
        }
        onWheel: (w) => {
            notches += w.angleDelta.y;
            while (Math.abs(notches) >= 120) {
                const a = root.roleAction(notches > 0 ? "up" : "down");
                notches -= Math.sign(notches) * 120;
                if (a) root.contract.invoke(a.id, a.arg);
            }
        }
    }
}
