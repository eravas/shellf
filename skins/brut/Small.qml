import QtQuick

// A small plate for the modules CARGO doesn't draw (launcher, window layout, wallpaper,
// polkit, config): its strip, an icon and the contract's label, with the level edge when not normal.
// Status-only modules hide when there's nothing to say: polkit when off, config at level
// normal. Anything unavailable or in error is stated (N/A, ERR), never blank.
Item {
    id: root
    required property var contract
    property var bar: null
    property var barWindow: null
    property var skin: null
    property bool compact: false
    property string edge: "left"
    // Host → view: this module is the open one. View → host: it transforms into its expanded
    // form (the panel starts at its plate, expandFrom, and covers it; the plate fades out).
    property bool expanded: false
    readonly property bool expandedOverlay: true
    readonly property var expandFrom: ({ x: plate.x, y: plate.y, width: plate.width, height: plate.height })
    readonly property string name: contract.name
    readonly property bool quiet: (name === "polkit" && (contract.state === "off" || contract.state === "idle"))
        || (name === "layout" && contract.state === "unavailable")
        || (name === "config" && contract.level === "normal")
    readonly property bool hidden: contract.state === "absent" || contract.state === "empty" || quiet
    readonly property real preferredLength: Math.ceil(plate.implicitHeight)   // whole pixels: crisp borders below
    implicitHeight: preferredLength
    visible: !hidden
    readonly property var c: Tokens.ok ? Tokens.t.color : null
    readonly property var sp: Tokens.ok ? Tokens.t.space.plateSmall : null
    readonly property real pad: Tokens.ok ? Tokens.pick(Tokens.t.space.barPad, compact) : 0
    readonly property bool unavailable: contract.state === "unavailable"
    readonly property bool error: contract.state === "error"
    readonly property string text: !Tokens.ok ? "" : error ? Tokens.t.codes.words.error : unavailable ? Tokens.t.codes.words.unavailable : contract.label

    readonly property var host: root.bar ?? root.barWindow
    readonly property bool primaryLeft: root.name === "layout"
    Press { visible: !root.primaryLeft; enabled: !root.primaryLeft && root.host !== null; host: root.host; contract: root.contract }
    MouseArea {
        anchors.fill: parent
        visible: root.primaryLeft
        enabled: root.primaryLeft && root.host !== null
        hoverEnabled: true
        cursorShape: Qt.PointingHandCursor
        acceptedButtons: Qt.LeftButton | Qt.RightButton
        onClicked: (m) => {
            const a = (root.contract.actions ?? []).find(x => x.role === "primary" && x.enabled);
            if (m.button === Qt.LeftButton && a) root.contract.invoke(a.id, a.arg);
            else root.host.togglePopover(root.contract.name);
        }
    }
    Plate {
        id: plate
        anchors { left: parent.left; right: parent.right; leftMargin: root.pad; rightMargin: root.pad }
        compact: root.compact
        code: Tokens.ok ? (Tokens.t.codes[root.name] ?? null) : null
        color: root.c ? (root.unavailable ? root.c.plateRecess : root.c.plate) : "transparent"
        // Unavailable: no solid border; the dashed outline (below) follows the plate's corners.
        border.color: !root.c ? "transparent" : root.unavailable ? root.c.transparent : root.c.plateBorder
        clip: true
        Item {
            width: parent.width
            height: root.sp ? root.sp.height : 0
            RoundTile {   // under the strip only the bottom corner rounds; in compact (no strip) both
                visible: root.contract.level !== "normal"
                anchors { left: parent.left; top: parent.top; bottom: parent.bottom }
                pattern: root.error ? "error" : root.contract.level === "critical" ? "critical" : root.contract.level === "warning" ? "warning" : "notice"
                radius: "plate"
                compact: root.compact
                bottomOnly: !root.compact
            }
            Row {
                readonly property real edgeW: root.contract.level !== "normal" && Tokens.ok ? Tokens.pick(Tokens.t.edge, root.compact) : 0
                anchors.centerIn: parent
                anchors.horizontalCenterOffset: edgeW / 2   // token-lint: allow (half the edge)
                spacing: root.sp ? root.sp.padX : 0
                Icon { anchors.verticalCenter: parent.verticalCenter; name: root.name; ink: root.c ? root.c.ink : "transparent" }
                BText {
                    visible: !root.compact
                    width: Math.min(implicitWidth, Math.max(0, plate.width - parent.edgeW - (root.sp ? root.sp.padX * 4 : 0) - (Tokens.ok ? Tokens.t.space.row.icon : 0)))   // token-lint: allow (icon, gap and both pads)
                    elide: Text.ElideRight
                    role: "mono"; size: "rowState"
                    color: root.c ? root.c.ink : "transparent"
                    text: root.text
                }
            }
        }
    }
    RoundTile {
        visible: root.unavailable
        anchors.fill: plate
        kind: "dash"
        pattern: "unavailableDash"
        radius: "plateOuter"
    }
}
