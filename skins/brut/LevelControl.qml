import QtQuick
import "../../presentation/common"

// A level row grown into its control (changes.md §7; audio-expansion.dc.html): the fill, now
// cobalt, with a 2 px light marker at the level and the value large on the right; muted: the
// slash pattern and MUTE. The icon on the left is the mute toggle (no divider after it).
// Input is the host's LevelSlider over the whole row (click or drag to set, wheel and Up/Down
// step, Left/Right ±1, Home/End the ends: every change is `set {percent}`); the icon sits
// above it and toggles mute (click, Enter, Space). Brightness has no mute: its icon is just
// an icon. Tab: the mute toggle, the slider, then the panel's buttons.
Item {
    id: root
    property var contract: null
    property var colors: null
    // The last contract it had: on close the panel's contract goes null while the slider may
    // still hold focus, and an item can't stop taking focus while it has it.
    property var lastContract: null
    onContractChanged: if (contract) lastContract = contract
    readonly property alias slider: levelSlider
    readonly property var tk: Tokens.ok ? Tokens.t : null
    readonly property var sp: tk ? tk.space.panel : null
    readonly property var d: lastContract ? lastContract.detail ?? ({}) : ({})
    readonly property bool muted: d.muted === true
    readonly property var muteAct: lastContract ? (lastContract.actions ?? []).find(a => a.id === "toggleMute") ?? null : null
    readonly property bool focused: levelSlider.activeFocus || mute.activeFocus
    implicitHeight: sp ? sp.control : 0
    height: visible ? implicitHeight : 0

    Rectangle {
        id: track
        anchors.fill: parent
        radius: root.tk ? root.tk.radius.small : 0
        color: root.tk ? root.tk.color.controlTrack : "transparent"
        border.width: !root.tk ? 0 : root.focused ? root.sp.focusRing : root.tk.border.row
        border.color: !root.colors ? "transparent" : root.focused ? root.colors.focus : root.colors.itemBorder
        clip: true

        Rectangle {   // the fill, at the slider's fraction (it follows detail.percent)
            id: fill
            anchors { left: parent.left; top: parent.top; bottom: parent.bottom; margins: track.border.width }
            width: (track.width - track.border.width - track.border.width) * levelSlider.fraction
            color: root.tk ? (root.muted ? root.tk.color.controlMuted : root.tk.color.controlFill) : "transparent"
        }
        RoundTile { visible: root.muted; anchors.fill: parent; kind: "fill"; pattern: "muted"; radius: "small" }
        Rectangle {   // the marker
            visible: !root.muted
            x: Math.max(track.border.width, fill.x + fill.width - width)
            anchors { top: parent.top; bottom: parent.bottom; margins: track.border.width }
            width: root.sp ? root.sp.marker : 0
            color: root.tk ? root.tk.color.controlMarker : "transparent"
        }
        BText {
            anchors { right: parent.right; rightMargin: root.sp ? root.sp.listPadX : 0; verticalCenter: parent.verticalCenter }
            role: root.muted ? "mono" : "ui"
            size: root.muted ? "rowTag" : "controlValue"
            color: root.tk ? root.tk.color.controlMarker : "transparent"
            text: !root.tk ? "" : root.muted ? root.tk.codes.words.muted
                : typeof root.d.percent === "number" ? `${Math.round(root.d.percent)}${root.tk.codes.words.percent}` : root.lastContract ? root.lastContract.label : ""
        }
    }
    Item {   // the icon: the mute toggle
        id: mute
        z: 1                         // above the slider; declared first: first in Tab order
        anchors { left: parent.left; top: parent.top; bottom: parent.bottom }
        width: root.sp ? root.sp.iconBox : 0
        readonly property bool usable: root.muteAct !== null && root.muteAct.enabled
        activeFocusOnTab: usable
        function press() { if (usable) root.lastContract.invoke(root.muteAct.id, root.muteAct.arg); }
        Keys.onReturnPressed: press()
        Keys.onEnterPressed: press()
        Keys.onSpacePressed: press()
        Rectangle {
            anchors.fill: parent
            anchors.margins: root.sp ? root.sp.focusRing : 0
            visible: mute.activeFocus
            color: root.tk ? root.tk.color.transparent : "transparent"
            radius: root.tk ? root.tk.radius.small : 0
            border.width: root.sp ? root.sp.focusRing : 0
            border.color: root.colors ? root.colors.focus : "transparent"
        }
        Icon {
            anchors.centerIn: parent
            size: root.sp ? root.sp.controlIcon : 0
            heavy: true
            name: !root.lastContract ? "" : root.lastContract.name === "brightness" ? "brightness" : root.muted ? `${root.lastContract.name}Muted` : root.lastContract.name
            ink: root.tk ? root.tk.color.controlMarker : "transparent"
        }
        MouseArea {
            anchors.fill: parent
            enabled: mute.usable
            onClicked: mute.press()
        }
    }
    LevelSlider {
        id: levelSlider
        anchors.fill: parent
        contract: root.lastContract ?? ({ name: "", detail: {}, actions: [] })
    }
}
