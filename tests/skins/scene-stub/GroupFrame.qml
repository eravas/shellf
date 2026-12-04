import QtQuick

// scene-stub's group frame (Stage 10d; used by scene-stub-inbar): a flat outline behind the
// bottom group, like brut's dock frame around its level rows. Other groups get nothing. The
// host places it around the group's regions as they are now, so it follows a push or an
// expansion; an expanded region and its panel draw above it.
Rectangle {
    required property string group
    property var skin: null
    property bool expanded: false
    readonly property real margin: 3
    visible: group === "bottom"
    color: "#304860"
    border.width: 2
    border.color: expanded ? "#e0a040" : "#6080a0"
    radius: 4
}
