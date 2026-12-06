import QtQuick

// A pattern inside a rounded element (the owner's rule: a marker follows its element's
// corners). The corners are baked into 9-slice images (gen-patterns.mjs, tokens `rounded`);
// this draws one with BorderImage, Round tiles, so the pattern stays continuous into the far
// corner. No shader, no mask.
//   kind "edge": a marker strip on the left, exactly the edge width (compact or not), its
//                left corners rounded at both ends, or only the bottom (`bottomOnly`: under a
//                cargo strip)
//   kind "fill": the whole area                kind "dash": a dashed outline on the edge
//   radius: a key of rounded.radii (plate, small, smallInner, plateOuter)
BorderImage {
    id: root
    property string kind: "edge"
    property string pattern: ""
    property string radius: "small"
    property bool compact: false
    property bool bottomOnly: false
    readonly property var tk: Tokens.ok ? Tokens.t : null
    readonly property int r: !tk ? 0 : kind === "dash" ? Math.max(Math.ceil(tk.rounded.radii[radius]), Math.ceil(tk.border.row)) : Math.ceil(tk.rounded.radii[radius])
    readonly property int w: tk ? Tokens.pick(tk.edge, compact) : 0
    readonly property string file: !tk || pattern === "" ? ""
        : kind === "edge" ? `edge-${pattern}-${radius}-${w}-${bottomOnly ? "bottom" : "both"}`
        : `${kind}-${pattern}-${radius}`
    source: visible && file !== "" ? Tokens.pattern(file) : ""
    width: kind === "edge" ? w : implicitWidth
    border { top: r; bottom: r; left: kind === "edge" ? 0 : r; right: kind === "edge" ? 0 : r }
    horizontalTileMode: kind === "edge" ? BorderImage.Stretch : BorderImage.Round
    verticalTileMode: BorderImage.Round
    smooth: false
    cache: true
}
