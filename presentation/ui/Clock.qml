import QtQuick

// The clock tile: inverted fill by default, time in UI sans-condensed, date in accent mono
// under a divider. Compact: hours over minutes, no weekday. Reads the contract's detail.
Item {
    id: root
    required property var contract
    property var tile: null
    property var bar: null
    property bool compact: false
    property string edge: "left"
    readonly property bool horizontal: edge === "top" || edge === "bottom"
    property bool expanded: false
    readonly property bool expandedOverlay: true
    readonly property var expandFrom: ({ x: plate.x, y: plate.y, width: plate.width, height: plate.height })
    readonly property var host: bar
    readonly property var d: contract.detail ?? ({})
    readonly property bool hidden: contract.state === "absent"
    readonly property real preferredLength: Math.ceil(horizontal ? plate.implicitWidth : plate.implicitHeight)
    implicitWidth: horizontal ? preferredLength : width
    implicitHeight: horizontal ? height : preferredLength
    visible: !hidden

    function two(n) { return n === undefined || n === null ? "--" : String(n).padStart(2, "0"); }   // token-lint: allow (two digits)
    readonly property date day: d.isoDate ? new Date(`${d.isoDate}T12:00:00`) : new Date(NaN)
    readonly property bool dayOk: !isNaN(day.getTime())
    readonly property real pad: Tokens.ok ? Tokens.pick(Tokens.t.space.barPad, compact) : 0
    readonly property var sp: Tokens.ok ? Tokens.t.space.clock : null
    readonly property var c: Tokens.ok ? Tokens.t.color : null
    readonly property string timeString: contract.state === "ok" || d.hours !== undefined
        ? (!horizontal && compact ? `${two(d.hours)}\n${two(d.minutes)}` : (d.timeText || `${two(d.hours)}:${two(d.minutes)}`))
        : contract.label

    Press { host: root.bar; contract: root.contract; tileId: root.tile ? root.tile.id : "" }
    Plate {
        id: plate
        anchors {
            left: root.horizontal ? undefined : parent.left
            right: root.horizontal ? undefined : parent.right
            top: root.horizontal ? parent.top : undefined
            bottom: root.horizontal ? parent.bottom : undefined
            leftMargin: root.horizontal ? 0 : root.pad
            rightMargin: root.horizontal ? 0 : root.pad
            topMargin: root.horizontal ? root.pad : 0
            bottomMargin: root.horizontal ? root.pad : 0
        }
        horizontal: root.horizontal
        compact: root.compact
        tile: root.tile
        fill: "inverted"
        basePattern: Tokens.ok ? Tokens.t.decor.clockPattern : "none"
        basePatternColor: root.c ? root.c.accent : "transparent"

        Item {
            readonly property real hPadX: root.sp ? Tokens.pick(root.sp.horizontalPadX, root.compact) : 0
            width: root.horizontal ? hRow.implicitWidth + hPadX + hPadX : parent.width
            implicitWidth: root.horizontal ? width : parent.width
            height: root.horizontal ? parent.height : implicitHeight
            implicitHeight: root.horizontal ? parent.height : (col.implicitHeight + (root.sp ? Tokens.pick(root.sp.padTop, root.compact) + Tokens.pick(root.sp.padBottom, root.compact) : 0))

            Row {
                id: hRow
                visible: root.horizontal
                anchors.centerIn: parent
                spacing: root.sp ? root.sp.horizontalGap : 0
                BText {
                    anchors.verticalCenter: parent.verticalCenter
                    size: root.compact ? "rowValue" : "panelTitle"
                    spacing: "clockTime"
                    color: root.c ? root.c.invertedInk : "transparent"
                    text: root.timeString
                }
                Rectangle {
                    anchors.verticalCenter: parent.verticalCenter
                    width: Tokens.ok ? Tokens.t.border.divider : 0
                    height: hDate.implicitHeight
                    color: root.c ? root.c.invertedDivider : "transparent"
                }
                BText {
                    id: hDate
                    anchors.verticalCenter: parent.verticalCenter
                    role: "mono"; size: "clockDate"; weight: "semibold"; spacing: "clockDate"
                    color: root.c ? root.c.accent : "transparent"
                    text: root.dayOk
                        ? Qt.formatDate(root.day, root.compact ? "dd MMM" : "ddd dd MMM").toUpperCase()
                        : (root.d.error || "")
                }
            }

            Column {
                id: col
                visible: !root.horizontal
                anchors {
                    left: parent.left; right: parent.right; top: parent.top
                    leftMargin: root.sp ? Tokens.pick(root.sp.padX, root.compact) : 0; rightMargin: anchors.leftMargin
                    topMargin: root.sp ? Tokens.pick(root.sp.padTop, root.compact) : 0
                }
                BText {
                    width: parent.width
                    horizontalAlignment: root.compact ? Text.AlignHCenter : Text.AlignLeft
                    size: root.compact ? "clockStacked" : "clockTime"
                    spacing: root.compact ? "" : "clockTime"
                    lineHeightToken: root.compact ? "clockStacked" : "clockTime"
                    color: root.c ? root.c.invertedInk : "transparent"
                    text: root.timeString
                }
                Item { width: 1; height: root.sp ? Tokens.pick(root.sp.dateGap, root.compact) : 0 }
                Rectangle { width: parent.width; height: Tokens.ok ? Tokens.t.border.divider : 0; color: root.c ? root.c.invertedDivider : "transparent" }
                Item { width: 1; height: root.sp ? Tokens.pick(root.sp.datePad, root.compact) : 0 }
                Item {
                    width: parent.width
                    height: date.implicitHeight
                    BText {
                        visible: !root.compact
                        anchors.left: parent.left
                        role: "mono"; size: "clockDate"; weight: "semibold"; spacing: "clockDate"
                        color: root.c ? root.c.accent : "transparent"
                        text: root.dayOk ? Qt.formatDate(root.day, "ddd").toUpperCase() : ""
                    }
                    BText {
                        id: date
                        anchors.right: root.compact ? undefined : parent.right
                        anchors.horizontalCenter: root.compact ? parent.horizontalCenter : undefined
                        role: "mono"; size: "clockDate"; weight: "semibold"; spacing: "clockDate"
                        color: root.c ? root.c.accent : "transparent"
                        text: root.dayOk ? Qt.formatDate(root.day, "dd MMM").toUpperCase() : (root.d.error || "")
                    }
                }
            }
        }
    }
}
