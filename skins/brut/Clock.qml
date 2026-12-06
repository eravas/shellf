import QtQuick

// The clock monolith (CARGO 01 CLK): warm black, time in Plex Sans Condensed, the date in
// orange mono under a divider, an orange corner mark. Compact: hours over minutes, no
// weekday. Reads the contract's detail (hours, minutes, isoDate); never a clock of its own.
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
    readonly property var host: bar ?? barWindow
    readonly property var d: contract.detail ?? ({})
    readonly property bool hidden: contract.state === "absent"
    readonly property real preferredLength: Math.ceil(plate.implicitHeight)   // whole pixels: crisp borders below
    implicitHeight: preferredLength
    visible: !hidden

    function two(n) { return n === undefined || n === null ? "--" : String(n).padStart(2, "0"); }   // token-lint: allow (two digits)
    readonly property date day: d.isoDate ? new Date(`${d.isoDate}T12:00:00`) : new Date(NaN)
    readonly property bool dayOk: !isNaN(day.getTime())
    readonly property real pad: Tokens.ok ? Tokens.pick(Tokens.t.space.barPad, compact) : 0
    readonly property var sp: Tokens.ok ? Tokens.t.space.clock : null

    Press { host: root.bar ?? root.barWindow; contract: root.contract }
    Plate {
        id: plate
        anchors { left: parent.left; right: parent.right; leftMargin: root.pad; rightMargin: root.pad }
        compact: root.compact
        code: Tokens.ok ? Tokens.t.codes.clock : null
        color: Tokens.ok ? Tokens.t.color.clock : "transparent"
        stripColor: Tokens.ok ? Tokens.t.color.clockStrip : "transparent"
        stripInk: Tokens.ok ? Tokens.t.color.clockStripInk : "transparent"
        stripIdx: Tokens.ok ? Tokens.t.color.clockStripIdx : "transparent"
        barcode: "barcodeClock"

        Item {
            width: parent.width
            height: implicitHeight
            implicitHeight: col.implicitHeight + (root.sp ? Tokens.pick(root.sp.padTop, root.compact) + Tokens.pick(root.sp.padBottom, root.compact) : 0)

            Column {
                id: col
                anchors { left: parent.left; right: parent.right; top: parent.top
                    leftMargin: root.sp ? Tokens.pick(root.sp.padX, root.compact) : 0; rightMargin: anchors.leftMargin
                    topMargin: root.sp ? Tokens.pick(root.sp.padTop, root.compact) : 0 }
                BText {
                    width: parent.width
                    horizontalAlignment: root.compact ? Text.AlignHCenter : Text.AlignLeft
                    size: root.compact ? "clockStacked" : "clockTime"
                    spacing: root.compact ? "" : "clockTime"
                    lineHeightToken: root.compact ? "clockStacked" : "clockTime"
                    color: Tokens.ok ? Tokens.t.color.clockInk : "transparent"
                    text: root.contract.state === "ok" || root.d.hours !== undefined
                        ? (root.compact ? `${root.two(root.d.hours)}\n${root.two(root.d.minutes)}` : (root.d.timeText || `${root.two(root.d.hours)}:${root.two(root.d.minutes)}`))
                        : root.contract.label
                }
                Item { width: 1; height: root.sp ? Tokens.pick(root.sp.dateGap, root.compact) : 0 }
                Rectangle { width: parent.width; height: Tokens.ok ? Tokens.t.border.divider : 0; color: Tokens.ok ? Tokens.t.color.clockDivider : "transparent" }
                Item { width: 1; height: root.sp ? Tokens.pick(root.sp.datePad, root.compact) : 0 }
                Item {
                    width: parent.width
                    height: date.implicitHeight
                    BText {
                        visible: !root.compact
                        anchors.left: parent.left
                        role: "mono"; size: "clockDate"; weight: "semibold"; spacing: "clockDate"
                        color: Tokens.ok ? Tokens.t.color.clockAccent : "transparent"
                        text: root.dayOk ? Qt.formatDate(root.day, "ddd").toUpperCase() : ""
                    }
                    BText {
                        id: date
                        anchors.right: root.compact ? undefined : parent.right
                        anchors.horizontalCenter: root.compact ? parent.horizontalCenter : undefined
                        role: "mono"; size: "clockDate"; weight: "semibold"; spacing: "clockDate"
                        color: Tokens.ok ? Tokens.t.color.clockAccent : "transparent"
                        text: root.dayOk ? Qt.formatDate(root.day, "dd MMM").toUpperCase() : (root.d.error || "")
                    }
                }
            }
            // The corner mark: two orange strokes in the top-right corner.
            Item {
                anchors { top: parent.top; right: parent.right
                    topMargin: root.sp ? Tokens.pick(root.sp.markInset, root.compact) : 0; rightMargin: anchors.topMargin }
                width: root.sp ? Tokens.pick(root.sp.mark, root.compact) : 0
                height: width
                Rectangle { anchors { top: parent.top; left: parent.left; right: parent.right } height: root.sp ? root.sp.markWidth : 0; color: Tokens.ok ? Tokens.t.color.clockAccent : "transparent" }
                Rectangle { anchors { top: parent.top; bottom: parent.bottom; right: parent.right } width: root.sp ? root.sp.markWidth : 0; color: Tokens.ok ? Tokens.t.color.clockAccent : "transparent" }
            }
        }
    }
}
