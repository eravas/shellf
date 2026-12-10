import QtQuick

// A small plate for utility/status tiles (layout, wallpaper, polkit, config):
// header, icon and label; the header takes the colour of a level that isn't normal. Hides when
// quiet/empty/absent. Collapses to icon-only (no header) in horizontal mode when budgeted by bar overflow.
Item {
    id: root
    required property var contract
    property var tile: null
    property var bar: null
    property bool compact: false
    property string edge: "left"
    readonly property bool horizontal: edge === "top" || edge === "bottom"
    property bool expanded: false
    property real maxLength: 0
    readonly property bool expandedOverlay: true
    readonly property var expandFrom: ({ x: plate.x, y: plate.y, width: plate.width, height: plate.height })
    readonly property string name: contract.name
    readonly property bool quiet: (name === "polkit" && (contract.state === "off" || contract.state === "idle"))
        || (name === "layout" && contract.state === "unavailable")
        || (name === "config" && contract.level === "normal")
    readonly property bool hidden: contract.state === "absent" || contract.state === "empty" || quiet
    visible: !hidden
    readonly property var tk: Tokens.ok ? Tokens.t : null
    readonly property var c: tk ? tk.color : null
    readonly property var sp: tk ? tk.space.plateSmall : null
    readonly property real pad: tk ? Tokens.pick(tk.space.barPad, compact) : 0
    readonly property real padX: sp ? sp.padX : 0
    readonly property var spStrip: tk ? tk.space.strip : null
    readonly property var stripCode: tk && tk.codes.strip ? (tk.codes.strip[name] ?? null) : null
    readonly property real stripExtra: !compact && stripCode && spStrip ? (horizontal ? spStrip.horizontalWidth : spStrip.height) + tk.border.divider : 0
    readonly property real iconW: tk ? tk.space.row.icon : 0
    readonly property bool unavailable: contract.state === "unavailable"
    readonly property bool error: contract.state === "error"
    readonly property string text: !tk ? "" : error ? tk.codes.words.error : unavailable ? tk.codes.words.unavailable : contract.label

    readonly property real fullHorizLen: Math.ceil(plate.inset + plate.inset + stripExtra + iconW + (compact ? 0 : padX + labelMeasure.implicitWidth) + padX + padX)
    readonly property real compactHorizLen: Math.ceil(plate.inset + plate.inset + iconW + padX + padX)
    readonly property real vertLen: Math.ceil(plate.inset + plate.inset + stripExtra + (sp ? sp.height : 0))
    readonly property real preferredLength: horizontal ? fullHorizLen : vertLen
    readonly property real minLength: horizontal ? compactHorizLen : vertLen
    readonly property bool condensed: horizontal && !compact && maxLength > 0 && maxLength < preferredLength
    readonly property bool iconOnly: compact || condensed
    implicitWidth: horizontal ? Math.ceil(plate.implicitWidth) : 0
    implicitHeight: horizontal ? 0 : Math.ceil(plate.implicitHeight)

    BText {
        id: labelMeasure
        visible: false
        role: "mono"; size: "rowState"
        text: root.text
    }

    readonly property var host: root.bar
    readonly property bool primaryLeft: root.name === "layout"
    Press { visible: !root.primaryLeft; enabled: !root.primaryLeft && root.host !== null; host: root.host; contract: root.contract; tileId: root.tile ? root.tile.id : "" }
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
            else root.host.togglePopover(root.contract.name, root.tile ? root.tile.id : "");
        }
    }
    Plate {
        id: plate
        x: root.horizontal ? 0 : root.pad
        y: root.horizontal ? root.pad : 0
        width: root.horizontal ? implicitWidth : Math.max(0, parent.width - root.pad - root.pad)
        height: root.horizontal ? Math.max(0, parent.height - root.pad - root.pad) : implicitHeight
        horizontal: root.horizontal
        compact: root.iconOnly
        tile: root.tile
        stripIndex: root.stripCode ? root.stripCode[0] : ""
        stripTag: root.stripCode ? root.stripCode[1] : ""
        mark: Tokens.markRole(root.contract)
        fill: root.unavailable ? "recess" : "default"
        hasOverrideBorder: root.unavailable
        overrideBorderColor: "transparent"
        basePattern: root.unavailable && root.tk ? root.tk.decor.indicator.unavailable : (root.tk ? root.tk.decor.platePattern : "none")
        basePatternColor: root.c ? (root.unavailable ? root.c.inkMuted : root.c.ink) : "transparent"
        clip: true
        Item {
            readonly property real padX: root.padX
            implicitWidth: root.horizontal ? Math.ceil(smallRow.implicitWidth + padX + padX) : 0
            implicitHeight: root.horizontal ? 0 : (root.sp ? root.sp.height : 0)
            width: root.horizontal ? implicitWidth : parent.width
            height: root.horizontal ? parent.height : (root.sp ? root.sp.height : 0)
            Row {
                id: smallRow
                anchors.centerIn: parent
                spacing: root.padX
                Icon { anchors.verticalCenter: parent.verticalCenter; name: root.name !== "layout" ? root.name : ({ dwindle: "layoutDwindle", scroll: "layoutScroll" })[root.contract.detail.mode] ?? "layout"; ink: plate.bodyInk }
                BText {
                    visible: !root.iconOnly
                    width: root.horizontal ? implicitWidth : Math.min(implicitWidth, Math.max(0, plate.width - (root.sp ? root.sp.padX * 4 : 0) - root.iconW))   // token-lint: allow (icon, gap and both pads)
                    elide: Text.ElideRight
                    role: "mono"; size: "rowState"
                    color: plate.bodyInk
                    text: root.text
                }
            }
        }
    }
}
