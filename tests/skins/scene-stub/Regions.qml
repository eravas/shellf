import QtQuick

// scene-stub's regions: the layout's rects, moved at runtime. On compactChanged it shifts
// every region 4 px away from the bar's outer edge (expanded: no shift), the way a scene
// skin would re-project its regions after a camera move. Set once per change; nothing runs.
QtObject {
    id: root
    required property var host          // the Bar: defaultRects, edge
    required property var transitions
    property real shift: 0
    readonly property var rects: {
        const out = {};
        for (const [n, r] of Object.entries(root.host.defaultRects))
            out[n] = { x: r.x + (root.host.edge === "left" ? root.shift : -root.shift), y: r.y, width: r.width, height: r.height, group: r.group };
        return out;
    }
    property Connections hook: Connections {
        target: root.transitions
        function onCompactChanged(compact) { root.shift = compact ? 4 : 0; }
    }
}
