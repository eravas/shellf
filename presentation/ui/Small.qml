import QtQuick

// A small plate for utility/status tiles (layout, wallpaper, polkit, config):
// icon + label, with level edge when not normal. Hides when quiet/empty/absent.
// Collapses to icon-only in horizontal mode when budgeted by bar overflow.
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
    readonly property real edgeW: contract.level !== "normal" && tk ? Tokens.pick(tk.edge, compact) : 0
    readonly property real iconW: tk ? tk.space.row.icon : 0
    readonly property bool unavailable: contract.state === "unavailable"
    readonly property bool error: contract.state === "error"
    readonly property string text: !tk ? "" : error ? tk.codes.words.error : unavailable ? tk.codes.words.unavailable : contract.label

    readonly property real fullHorizLen: Math.ceil(plate.inset + plate.inset + edgeW + iconW + (compact ? 0 : padX + labelMeasure.implicitWidth) + padX + padX)
    readonly property real compactHorizLen: Math.ceil(plate.inset + plate.inset + edgeW + iconW + padX + padX)
    readonly property real vertLen: Math.ceil(plate.inset + plate.inset + (sp ? sp.height : 0))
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
        fill: root.unavailable ? "recess" : "default"
        hasOverrideBorder: root.unavailable
        overrideBorderColor: "transparent"
        basePattern: root.unavailable && root.tk ? root.tk.decor.indicator.unavailable : (root.tk ? root.tk.decor.platePattern : "none")
        basePatternColor: root.c ? (root.unavailable ? root.c.inkMuted : root.c.ink) : "transparent"
        clip: true
        Item {
            readonly property real padX: root.padX
            implicitWidth: root.horizontal ? Math.ceil(smallRow.edgeW + smallRow.implicitWidth + padX + padX) : 0
            implicitHeight: root.horizontal ? 0 : (root.sp ? root.sp.height : 0)
            width: root.horizontal ? implicitWidth : parent.width
            height: root.horizontal ? parent.height : (root.sp ? root.sp.height : 0)
            SurfaceFill {
                visible: root.contract.level !== "normal"
                anchors { left: parent.left; top: parent.top; bottom: parent.bottom }
                width: root.tk ? Tokens.pick(root.tk.edge, root.iconOnly) : 0
                topLeftRadius: plate.radius
                bottomLeftRadius: plate.radius
                fillColor: !root.c ? "transparent" : root.error || root.contract.level === "critical" ? root.c.critical : root.contract.level === "warning" ? root.c.accent : Tokens.mark(root.contract)
                pattern: !root.tk ? "none" : root.error ? root.tk.decor.indicator.error
                    : root.contract.level === "critical" ? root.tk.decor.indicator.critical
                    : root.contract.level === "warning" ? root.tk.decor.indicator.warning
                    : root.tk.decor.indicator.notice
                patternColor: !root.c ? "transparent" : root.error || root.contract.level === "critical" ? root.c.criticalInk : root.contract.level === "warning" ? root.c.accentInk : Tokens.markInk(root.contract)
            }
            Row {
                id: smallRow
                readonly property real edgeW: root.contract.level !== "normal" && root.tk ? Tokens.pick(root.tk.edge, root.iconOnly) : 0
                anchors.centerIn: parent
                anchors.horizontalCenterOffset: edgeW / 2   // token-lint: allow (half the edge)
                spacing: root.padX
                Icon { anchors.verticalCenter: parent.verticalCenter; name: root.name; ink: root.c ? root.c.ink : "transparent" }
                BText {
                    visible: !root.iconOnly
                    width: root.horizontal ? implicitWidth : Math.min(implicitWidth, Math.max(0, plate.width - parent.edgeW - (root.sp ? root.sp.padX * 4 : 0) - root.iconW))   // token-lint: allow (icon, gap and both pads)
                    elide: Text.ElideRight
                    role: "mono"; size: "rowState"
                    color: root.c ? root.c.ink : "transparent"
                    text: root.text
                }
            }
        }
    }
}
