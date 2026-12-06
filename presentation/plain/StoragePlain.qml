pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Effects
import Quickshell
import "skin.mjs" as S

// Plain view of the storage contract: one small object per removable volume, its icon by
// kind (USB stick, SD card, external disk, optical, anything else as a phone). LUKS volumes
// are visibly different: a frame, plus a padlock badge (closed + notice color when locked,
// open when unlocked). A volume an action is running on is dimmed; one whose last action
// failed has a warning frame. Click: the storage popover (one section per volume). With no
// volumes, or on error, it is PlainItem (hidden when empty, per the skin; shown on error).
Column {
    id: root
    required property var contract
    // Host → view (Bar.qml, the region protocol): set and kept current by the host.
    property bool compact: false
    property string edge: "left"
    required property var barWindow
    required property var skin
    readonly property var t: (skin && skin.tokens) || S.EMPTY_TOKENS
    // The model re-derives on any UDisks2 change, even one that changes nothing here (an
    // ignored device): a new array with the same volumes made the Repeater rebuild every cell,
    // a repaint with nothing visible changed (Stage 10c's exemption; traced in 10d). The old
    // array is kept while the content is the same.
    readonly property var latest: contract.detail.volumes ?? []
    property var vols: []
    onLatestChanged: if (JSON.stringify(latest) !== JSON.stringify(vols)) vols = latest
    Component.onCompleted: vols = latest
    readonly property var icons: ({ usb: "media-removable-symbolic", sd: "media-flash-symbolic", disk: "drive-harddisk-usb-symbolic",
        optical: "media-optical-symbolic", other: "phone-symbolic" })
    spacing: 4

    Loader {
        active: (root.vols.length === 0 && root.contract.state !== "off") || root.contract.state === "error"
        visible: active && item !== null && item.visible
        width: root.width
        Component.onCompleted: setSource("PlainItem.qml", { contract: root.contract, width: root.width, skin: root.skin, bar: root.barWindow })
    }
    readonly property bool hidden: root.vols.length === 0 && (root.contract.state === "empty" || root.contract.state === "off")
    visible: !hidden

    Repeater {
        model: root.vols

        Item {
            id: cell
            required property var modelData
            readonly property var v: modelData
            readonly property int size: root.t.icon.bar
            width: root.width
            height: size + 8

            Rectangle {   // LUKS frame; a warning frame after a failed action
                anchors.centerIn: parent
                width: cell.size + 8
                height: cell.size + 6
                radius: root.t.radii.attention
                color: "transparent"
                visible: cell.v.encrypted || cell.v.error !== ""
                border.width: cell.v.error !== "" ? 2 : 1
                border.color: cell.v.error !== "" ? root.t.colors.warning : cell.v.unlocked ? root.t.colors.dim : root.t.colors.notice
            }
            Image {
                id: icon
                anchors.centerIn: parent
                width: cell.size
                height: cell.size
                sourceSize: Qt.size(cell.size, cell.size)
                source: Quickshell.iconPath(root.icons[cell.v.kind] ?? root.icons.other)
                visible: false
            }
            MultiEffect {
                anchors.fill: icon
                source: icon
                brightness: 1.0
                colorization: 1.0
                colorizationColor: cell.v.mountpoints.length || cell.v.encrypted ? root.t.colors.fg : root.t.colors.dim
                opacity: cell.v.busy ? 0.4 : 1
            }
            Image {   // padlock badge, bottom right
                id: badge
                visible: false
                width: cell.size / 2
                height: cell.size / 2
                x: (cell.width + cell.size) / 2 - width / 2
                y: cell.height - height - 1
                sourceSize: Qt.size(width, height)
                source: cell.v.encrypted ? Quickshell.iconPath(cell.v.unlocked ? "changes-allow-symbolic" : "channel-secure-symbolic") : ""
            }
            MultiEffect {
                anchors.fill: badge
                source: badge
                visible: cell.v.encrypted
                brightness: 1.0
                colorization: 1.0
                colorizationColor: cell.v.unlocked ? root.t.colors.fg : root.t.colors.notice
            }
            MouseArea {
                anchors.fill: parent
                acceptedButtons: Qt.LeftButton | Qt.RightButton
                onClicked: root.barWindow.togglePopover(root.contract.name)
            }
        }
    }
}
