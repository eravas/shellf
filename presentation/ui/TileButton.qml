import QtQuick

// A button inside the system tile: the theme switcher (inverted, as it previews the other scheme;
// a click toggles it) or the power menu (a click opens it).
Item {
    id: root
    required property var contract
    property var bar: null
    property string tileId: ""
    property string edge: "left"
    property bool compact: false
    readonly property bool horizontal: edge === "top" || edge === "bottom"
    readonly property bool isTheme: contract.name === "theme"
    property string mark: ""
    readonly property var tk: Tokens.ok ? Tokens.t : null
    readonly property var c: tk ? tk.color : null
    readonly property var sp: tk ? tk.space.power : null
    readonly property real inset: tk ? Tokens.pick(tk.space.barPad, compact) + Math.ceil(tk.border.plate) : 0
    readonly property bool dark: contract.state === "dark"
    readonly property real fullLength: !sp ? 0 : horizontal ? Tokens.pick(sp.horizontalWidth, compact) : sp.height
    readonly property var expandFrom: ({ x: face.x, y: face.y, width: face.width, height: face.height })

    SurfaceFill {
        id: face
        x: root.horizontal ? 0 : root.inset
        y: root.horizontal ? root.inset : 0
        width: Math.max(0, root.width - x - x)
        height: Math.max(0, root.height - y - y)
        radius: root.tk ? root.tk.radius.small : 0
        fillColor: !root.c ? "transparent" : root.mark !== "" ? root.c[root.mark]
            : root.isTheme ? (root.dark ? root.c.ink : root.c.well) : root.c.transparent
        Icon {
            anchors.centerIn: parent
            name: root.isTheme ? (root.dark ? "themeLight" : "themeDark") : "power"
            heavy: true
            size: root.sp ? root.sp.icon : 0
            ink: !root.c ? "transparent" : root.mark !== "" ? Tokens.roleInk(root.mark)
                : root.isTheme ? (root.dark ? root.c.well : root.c.wellInk) : root.c.ink
        }
    }
    Press { enabled: !root.isTheme && root.bar !== null; visible: enabled; host: root.bar; contract: root.contract; tileId: root.tileId }
    MouseArea {
        anchors.fill: parent
        enabled: root.isTheme
        visible: enabled
        cursorShape: Qt.PointingHandCursor
        onClicked: root.contract.invoke("toggle", {})
    }
}
