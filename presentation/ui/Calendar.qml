pragma ComponentBehavior: Bound

import QtQuick
import "calendar.mjs" as Cal

// One month of the Codex's almanac: the one `offset` months from the clock's detail.isoDate.
Column {
    id: root
    property string iso: ""
    property int offset: 0
    property bool showDate: true
    property real rowHeight: 0
    property var colors: null
    readonly property var tk: Tokens.ok ? Tokens.t : null
    readonly property var sp: tk ? tk.space.panel : null
    readonly property var day: Cal.parseIso(iso)
    readonly property var loc: Qt.locale()
    readonly property var month: day ? Cal.shiftMonth(day, offset) : null
    readonly property var grid: month ? Cal.monthGrid(month.year, month.month, loc.firstDayOfWeek, day) : null
    readonly property real cell: width / 7   // token-lint: allow (seven days a week)
    spacing: sp ? sp.lineGap : 0
    height: visible ? implicitHeight : 0

    BText {
        visible: root.day !== null
        role: "mono"; size: "code"; weight: "bold"
        color: root.colors ? root.colors.ink : "transparent"
        text: root.month ? `${root.loc.monthName(root.month.month - 1, Locale.LongFormat).toUpperCase()} ${root.month.year}` : ""
    }
    Row {
        visible: root.grid !== null
        Repeater {
            model: root.grid ? root.grid.weekdays : []
            BText {
                required property int modelData
                width: root.cell
                horizontalAlignment: Text.AlignHCenter
                role: "mono"; size: "panelSub"
                color: root.colors ? root.colors.sub : "transparent"
                text: root.loc.dayName(modelData, Locale.NarrowFormat).toUpperCase()
            }
        }
    }
    Repeater {
        model: root.grid ? root.grid.weeks : []
        Row {
            id: week
            required property var modelData
            Repeater {
                model: week.modelData
                Item {
                    id: c
                    required property var modelData
                    width: root.cell
                    height: root.rowHeight
                    Rectangle {
                        visible: c.modelData.today
                        anchors.centerIn: parent
                        width: Math.min(c.width, c.height)
                        height: width
                        radius: root.tk ? root.tk.radius.small : 0
                        color: root.colors ? root.colors.current : "transparent"
                    }
                    BText {
                        anchors.centerIn: parent
                        role: "ui"; size: "calDay"; weight: c.modelData.today ? "bold" : "medium"
                        opacity: c.modelData.inMonth ? 1 : (root.sp ? root.sp.disabledOpacity : 1)
                        color: !root.colors ? "transparent" : c.modelData.today ? root.colors.currentInk : c.modelData.inMonth ? root.colors.ink : root.colors.sub
                        text: String(c.modelData.day)
                    }
                }
            }
        }
    }
    BText {
        visible: root.showDate && root.day !== null
        topPadding: root.sp ? root.sp.rowSpacing : 0
        role: "ui"; size: "panelBody"; weight: "medium"
        color: root.colors ? root.colors.ink : "transparent"
        text: root.day ? new Date(root.day.year, root.day.month - 1, root.day.day).toLocaleDateString(root.loc, Locale.LongFormat) : ""
    }
}
