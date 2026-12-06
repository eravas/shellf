import QtQuick

// Bottom dock actions: half-width safety-orange power button (opens the power menu) and
// half-width light/dark theme toggle button (switches the skin scheme and system color-scheme).
Item {
    id: root
    required property var contract
    property var bar: null
    property var barWindow: null
    property var skin: null
    property bool compact: false
    property string edge: "left"
    // Transforms into its expanded form, starting at the power button (expandFrom).
    property bool expanded: false
    readonly property bool expandedOverlay: true
    readonly property var expandFrom: ({ x: face.x, y: face.y, width: face.width, height: face.height })
    readonly property bool hidden: contract.state === "absent"
    readonly property var sp: Tokens.ok ? Tokens.t.space.power : null
    readonly property real preferredLength: sp ? sp.gapTop + sp.height : 0
    implicitHeight: preferredLength
    visible: !hidden
    readonly property var c: Tokens.ok ? Tokens.t.color : null
    readonly property real pad: Tokens.ok ? Tokens.pick(Tokens.t.space.barPad, compact) : 0
    readonly property var host: root.bar ?? root.barWindow
    readonly property var themeContract: host && host.byName ? host.byName.theme ?? null : null
    readonly property bool isDark: themeContract ? themeContract.state === "dark" : false
    readonly property real gap: sp ? sp.gap : 0
    readonly property real innerW: Math.max(0, width - pad - pad)
    readonly property real halfW: Math.floor((innerW - gap) / 2)   // token-lint: allow (split power and theme buttons)
    readonly property real otherW: Math.max(0, innerW - halfW - gap)

    Rectangle {
        id: face
        x: root.edge === "left" ? root.pad : root.pad + root.otherW + root.gap
        y: root.sp ? root.sp.gapTop : 0
        width: root.halfW
        height: root.sp ? root.sp.height : 0
        radius: Tokens.ok ? Tokens.t.radius.plate : 0
        color: !root.c ? "transparent" : root.contract.state === "error" ? root.c.critical : root.c.power
        border.width: Tokens.ok ? Tokens.t.border.plate : 0
        border.color: root.c ? root.c.powerBorder : "transparent"
        Icon { anchors.centerIn: parent; name: "power"; heavy: true; size: root.sp ? root.sp.icon : 0; ink: !root.c ? "transparent" : root.contract.state === "error" ? root.c.criticalInk : root.c.powerInk }
        Press { host: root.host; contract: root.contract }
    }

    Rectangle {
        id: themeFace
        x: root.edge === "left" ? face.x + face.width + root.gap : root.pad
        y: face.y
        width: root.otherW
        height: face.height
        radius: Tokens.ok ? Tokens.t.radius.plate : 0
        color: !root.c ? "transparent" : root.isDark ? root.c.plate : root.c.clock
        border.width: Tokens.ok ? Tokens.t.border.plate : 0
        border.color: root.c ? root.c.plateBorder : "transparent"
        Icon {
            anchors.centerIn: parent
            name: root.isDark ? "themeLight" : "themeDark"
            heavy: true
            size: root.sp ? root.sp.icon : 0
            ink: !root.c ? "transparent" : root.isDark ? root.c.ink : root.c.clockInk
        }
        MouseArea {
            anchors.fill: parent
            cursorShape: Qt.PointingHandCursor
            onClicked: if (root.themeContract) root.themeContract.invoke("toggle", {})
        }
    }
}
