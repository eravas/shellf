import QtQuick

// A module's pointer input, under its content: left click opens the module (the host's
// popover or in-bar expansion: host.togglePopover), right click runs its enabled primary
// action (mute for audio). Controls inside a module (workspace slots) sit above and win.
MouseArea {
    id: root
    property var host: null
    property var contract: null
    anchors.fill: parent
    enabled: host !== null
    hoverEnabled: true
    cursorShape: Qt.PointingHandCursor
    acceptedButtons: Qt.LeftButton | Qt.RightButton
    onClicked: (m) => {
        const a = (root.contract.actions ?? []).find(x => x.role === "primary" && x.enabled);
        if (m.button === Qt.RightButton && a) root.contract.invoke(a.id, a.arg);
        else root.host.togglePopover(root.contract.name);
    }
}
