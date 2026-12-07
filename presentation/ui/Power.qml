import QtQuick

// Bottom dock actions: half-width accent power button and half-width light/dark theme toggle.
// (Stage 2 splits power and theme into separate configurable tile types.)
Item {
    id: root
    required property var contract
    property var bar: null
    property bool compact: false
    property string edge: "left"
    property bool expanded: false
    readonly property bool expandedOverlay: true
    readonly property var expandFrom: ({ x: face.x, y: face.y, width: face.width, height: face.height })
    readonly property bool hidden: contract.state === "absent"
    readonly property var tk: Tokens.ok ? Tokens.t : null
    readonly property var sp: tk ? tk.space.power : null
    readonly property real preferredLength: sp ? sp.gapTop + sp.height : 0
    implicitHeight: preferredLength
    visible: !hidden
    readonly property var c: tk ? tk.color : null
    readonly property real pad: tk ? Tokens.pick(tk.space.barPad, compact) : 0
    readonly property var host: root.bar
    readonly property var themeContract: host && host.byName ? host.byName.theme ?? null : null
    readonly property bool isDark: themeContract ? themeContract.state === "dark" : false
    readonly property real gap: sp ? sp.gap : 0
    readonly property real innerW: Math.max(0, width - pad - pad)
    readonly property real halfW: Math.floor((innerW - gap) / 2)   // token-lint: allow (split power and theme buttons)
    readonly property real otherW: Math.max(0, innerW - halfW - gap)

    SurfaceFill {
        id: face
        x: root.edge === "left" ? root.pad : root.pad + root.otherW + root.gap
        y: root.sp ? root.sp.gapTop : 0
        width: root.halfW
        height: root.sp ? root.sp.height : 0
        radius: root.tk ? root.tk.radius.plate : 0
        fillColor: !root.c ? "transparent" : root.contract.state === "error" ? root.c.critical : root.c.accent
        borderWidth: root.tk ? root.tk.border.plate : 0
        borderColor: fillColor
        Icon { anchors.centerIn: parent; name: "power"; heavy: true; size: root.sp ? root.sp.icon : 0; ink: !root.c ? "transparent" : root.contract.state === "error" ? root.c.criticalInk : root.c.accentInk }
        Press { host: root.host; contract: root.contract }
    }

    SurfaceFill {
        id: themeFace
        x: root.edge === "left" ? face.x + face.width + root.gap : root.pad
        y: face.y
        width: root.otherW
        height: face.height
        radius: root.tk ? root.tk.radius.plate : 0
        fillColor: !root.c ? "transparent" : root.isDark ? root.c.fill : root.c.invertedFill
        borderWidth: root.tk ? root.tk.border.plate : 0
        borderColor: fillColor
        Icon {
            anchors.centerIn: parent
            name: root.isDark ? "themeLight" : "themeDark"
            heavy: true
            size: root.sp ? root.sp.icon : 0
            ink: !root.c ? "transparent" : root.isDark ? root.c.ink : root.c.invertedInk
        }
        MouseArea {
            anchors.fill: parent
            cursorShape: Qt.PointingHandCursor
            onClicked: if (root.themeContract) root.themeContract.invoke("toggle", {})
        }
    }
}
