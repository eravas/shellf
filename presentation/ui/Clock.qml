import QtQuick

// The clock tile: a surface plate in light, the inverted well in dark; time in UI sans-condensed, date in accent mono
// under a divider. Compact (or condensed on overflow): hours over minutes, no weekday, no strip.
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
    readonly property var host: bar
    readonly property var d: contract.detail ?? ({})
    readonly property bool hidden: contract.state === "absent"
    visible: !hidden

    function two(n) { return n === undefined || n === null ? "--" : String(n).padStart(2, "0"); }   // token-lint: allow (two digits)
    readonly property date day: d.isoDate ? new Date(`${d.isoDate}T12:00:00`) : new Date(NaN)
    readonly property bool dayOk: !isNaN(day.getTime())
    readonly property var tk: Tokens.ok ? Tokens.t : null
    readonly property real pad: tk ? Tokens.pick(tk.space.barPad, compact) : 0
    readonly property var sp: tk ? tk.space.clock : null
    readonly property var spStrip: tk ? tk.space.strip : null
    readonly property var c: tk ? tk.color : null
    readonly property var stripCode: tk && tk.codes.strip ? (tk.codes.strip.clock ?? null) : null
    readonly property string fullTime: contract.state === "ok" || d.hours !== undefined
        ? (d.timeText || `${two(d.hours)}:${two(d.minutes)}`) : contract.label
    readonly property string stackedTime: contract.state === "ok" || d.hours !== undefined
        ? `${two(d.hours)}\n${two(d.minutes)}` : contract.label
    readonly property string fullDate: dayOk ? Qt.formatDate(day, "ddd dd MMM").toUpperCase() : (d.error || "")
    readonly property string shortDate: dayOk ? Qt.formatDate(day, "dd MMM").toUpperCase() : (d.error || "")

    readonly property real stripExtra: spStrip && tk ? ((horizontal ? spStrip.horizontalWidth : spStrip.height) + tk.border.divider) : 0
    readonly property real divW: tk ? tk.border.divider : 0
    readonly property real hGap: sp ? sp.horizontalGap : 0
    readonly property real fullHorizLen: Math.ceil(plate.inset + plate.inset + stripExtra
        + (sp ? Tokens.pick(sp.horizontalPadX, false) * 2 : 0) + hTimeFullM.implicitWidth + hGap + divW + hGap + hDateFullM.implicitWidth)   // token-lint: allow (both horizontal pads)
    readonly property real compactHorizLen: Math.ceil(plate.inset + plate.inset
        + (sp ? Tokens.pick(sp.horizontalPadX, true) * 2 : 0) + hTimeCompactM.implicitWidth + hGap + divW + hGap + hDateShortM.implicitWidth)   // token-lint: allow (both horizontal pads)
    readonly property real fullVertLen: Math.ceil(plate.inset + plate.inset + stripExtra
        + (sp ? Tokens.pick(sp.padTop, false) + Tokens.pick(sp.padBottom, false) + Tokens.pick(sp.dateGap, false) + Tokens.pick(sp.datePad, false) : 0)
        + divW + vTimeFullM.implicitHeight + hDateFullM.implicitHeight)
    readonly property real compactVertLen: Math.ceil(plate.inset + plate.inset
        + (sp ? Tokens.pick(sp.padTop, true) + Tokens.pick(sp.padBottom, true) + Tokens.pick(sp.dateGap, true) + Tokens.pick(sp.datePad, true) : 0)
        + divW + vTimeCompactM.implicitHeight + hDateShortM.implicitHeight)

    readonly property real preferredLength: horizontal ? (compact ? compactHorizLen : fullHorizLen) : (compact ? compactVertLen + stripExtra : fullVertLen)
    readonly property real minLength: horizontal ? compactHorizLen : compactVertLen
    readonly property bool condensed: maxLength > 0 && maxLength < preferredLength
    readonly property bool isCompact: compact || condensed
    readonly property string timeString: !horizontal && isCompact ? stackedTime : fullTime
    implicitWidth: horizontal ? Math.ceil(plate.implicitWidth) : 0
    implicitHeight: horizontal ? 0 : Math.ceil(plate.implicitHeight)

    BText { id: hTimeFullM; visible: false; size: "panelTitle"; spacing: "clockTime"; text: root.fullTime }
    BText { id: hTimeCompactM; visible: false; size: "rowValue"; spacing: "clockTime"; text: root.fullTime }
    BText { id: vTimeFullM; visible: false; size: "clockTime"; spacing: "clockTime"; lineHeightToken: "clockTime"; text: root.fullTime }
    BText { id: vTimeCompactM; visible: false; size: "clockStacked"; lineHeightToken: "clockStacked"; text: root.stackedTime }
    BText { id: hDateFullM; visible: false; role: "mono"; size: "clockDate"; weight: "semibold"; spacing: "clockDate"; text: root.fullDate }
    BText { id: hDateShortM; visible: false; role: "mono"; size: "clockDate"; weight: "semibold"; spacing: "clockDate"; text: root.shortDate }

    Press { host: root.bar; contract: root.contract; tileId: root.tile ? root.tile.id : "" }
    Plate {
        id: plate
        x: root.horizontal ? 0 : root.pad
        y: root.horizontal ? root.pad : 0
        width: root.horizontal ? implicitWidth : Math.max(0, parent.width - root.pad - root.pad)
        height: root.horizontal ? Math.max(0, parent.height - root.pad - root.pad) : implicitHeight
        horizontal: root.horizontal
        compact: root.isCompact
        condensed: root.condensed
        tile: root.tile
        fill: root.tk && root.tk.scheme === "light" ? "default" : "inverted"
        stripIndex: root.stripCode ? root.stripCode[0] : ""
        stripTag: root.stripCode ? root.stripCode[1] : ""
        basePattern: Tokens.ok ? Tokens.t.decor.clockPattern : "none"
        basePatternColor: root.c ? root.c.accent : "transparent"

        Item {
            readonly property real hPadX: root.sp ? Tokens.pick(root.sp.horizontalPadX, root.isCompact) : 0
            implicitWidth: root.horizontal ? (hRow.implicitWidth + hPadX + hPadX) : 0
            implicitHeight: root.horizontal ? 0 : (col.implicitHeight + (root.sp ? Tokens.pick(root.sp.padTop, root.isCompact) + Tokens.pick(root.sp.padBottom, root.isCompact) : 0))
            width: root.horizontal ? implicitWidth : parent.width
            height: root.horizontal ? parent.height : implicitHeight

            Row {
                id: hRow
                visible: root.horizontal
                anchors.centerIn: parent
                spacing: root.hGap
                BText {
                    anchors.verticalCenter: parent.verticalCenter
                    size: root.isCompact ? "rowValue" : "panelTitle"
                    spacing: "clockTime"
                    color: plate.bodyInk
                    text: root.timeString
                }
                Rectangle {
                    anchors.verticalCenter: parent.verticalCenter
                    width: root.divW
                    height: hDate.implicitHeight
                    color: Tokens.alpha(plate.bodyInk, "tint")
                }
                BText {
                    id: hDate
                    anchors.verticalCenter: parent.verticalCenter
                    role: "mono"; size: "clockDate"; weight: "semibold"; spacing: "clockDate"
                    color: root.c ? root.c.accent : "transparent"
                    text: root.isCompact ? root.shortDate : root.fullDate
                }
            }

            Column {
                id: col
                visible: !root.horizontal
                anchors {
                    left: parent.left; right: parent.right; top: parent.top
                    leftMargin: root.sp ? Tokens.pick(root.sp.padX, root.isCompact) : 0; rightMargin: anchors.leftMargin
                    topMargin: root.sp ? Tokens.pick(root.sp.padTop, root.isCompact) : 0
                }
                BText {
                    width: parent.width
                    horizontalAlignment: root.isCompact ? Text.AlignHCenter : Text.AlignLeft
                    size: root.isCompact ? "clockStacked" : "clockTime"
                    spacing: root.isCompact ? "" : "clockTime"
                    lineHeightToken: root.isCompact ? "clockStacked" : "clockTime"
                    color: plate.bodyInk
                    text: root.timeString
                }
                Item { width: 1; height: root.sp ? Tokens.pick(root.sp.dateGap, root.isCompact) : 0 }
                Rectangle { width: parent.width; height: root.divW; color: Tokens.alpha(plate.bodyInk, "tint") }
                Item { width: 1; height: root.sp ? Tokens.pick(root.sp.datePad, root.isCompact) : 0 }
                BText {
                    id: date
                    width: parent.width
                    horizontalAlignment: Text.AlignHCenter
                    fontSizeMode: Text.HorizontalFit
                    minimumPixelSize: Tokens.ok ? Tokens.t.type.size.rail : 1
                    role: "mono"; size: "clockDate"; weight: "semibold"; spacing: "clockDate"
                    color: root.c ? root.c.accent : "transparent"
                    text: root.isCompact ? root.shortDate : root.fullDate
                }
            }
        }
    }
}
