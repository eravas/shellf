import QtQuick

// scene-stub's lock view: the time, and on the primary screen a password field (Enter
// submits, Esc clears without touching PAM). It holds an unlock PAM has granted
// (holdsUnlock) for options.holdMs while it fades out, then releases it through the host;
// holdMs -1 (scene-stub-stuck) never releases, so the host's deadline has to.
Rectangle {
    id: root
    required property var contract   // lock
    required property var clock
    required property bool primary
    property var skin: null
    property var host: null          // LockScreen: releaseUnlock(), transitions, options
    readonly property int holdMs: host && host.options && typeof host.options.holdMs === "number" ? host.options.holdMs : 0
    readonly property bool holdsUnlock: holdMs !== 0
    color: "#203040"

    function submit() {
        if (!root.contract.detail.canSubmit || field.text === "") return;
        const s = field.text;
        field.text = "";
        root.contract.invoke("submit", { password: s });
    }
    readonly property string st: contract.state
    onStChanged: { field.text = ""; if (primary) field.forceActiveFocus(); }
    Component.onCompleted: if (primary) field.forceActiveFocus()

    Connections {
        target: root.host ? root.host.transitions : null
        function onUnlockRequested() {
            if (root.holdMs < 0) return;
            root.holdStart = Date.now();
            fade.start();
            release.interval = root.holdMs;
            release.restart();
        }
        function onLockShown() { root.opacity = 1; }
    }
    NumberAnimation { id: fade; target: root; property: "opacity"; to: 0.2; duration: Math.max(0, root.holdMs) }
    // A QML Timer can fire a little early (it runs on the animation clock): hold for the full
    // holdMs of wall time.
    property double holdStart: 0
    Timer {
        id: release
        onTriggered: {
            const left = root.holdMs - (Date.now() - root.holdStart);
            if (left > 0) { interval = left; restart(); }
            else if (root.host) root.host.releaseUnlock();
        }
    }

    Column {
        anchors.centerIn: parent
        spacing: 12
        Text { text: root.clock.label; color: "#e8f0ec"; font.pixelSize: 48; anchors.horizontalCenter: parent.horizontalCenter }
        Rectangle {
            visible: root.primary
            width: 280
            height: 32
            color: "#e8f0ec"
            TextInput {
                id: field
                anchors.fill: parent
                anchors.margins: 6
                echoMode: TextInput.Password
                focus: root.primary
                Keys.onReturnPressed: root.submit()
                Keys.onEnterPressed: root.submit()
                Keys.onEscapePressed: text = ""
            }
        }
        Text { visible: root.primary; text: root.contract.state + (root.contract.detail.lastError ? " · " + root.contract.detail.lastError : ""); color: "#a0b0c0"; font.pixelSize: 12 }
    }
}
