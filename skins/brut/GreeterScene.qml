pragma ComponentBehavior: Bound

import QtQuick

// Pure, contract-free greeter backdrop for brut (Phase 5). Receives only primitive clock
// / phase / backdrop inputs so pre-rendered awww/time-of-day tetrapod sundial assets +
// 2D QML overlays can later slot straight in here without touching auth or greetd logic.
// Static at rest: zero repeating timers or infinite animations.
Rectangle {
    id: root
    property int hours: 0
    property int minutes: 0
    property string phase: "idle"
    property string backgroundImage: ""

    readonly property var tk: Tokens.ok ? Tokens.t : null
    readonly property var sp: tk ? tk.space.lock : null
    readonly property var c: tk ? tk.color : null

    function imageUrl(p) {
        if (!p) return "";
        if (p.indexOf("://") !== -1) return p;
        return "file://" + p.replace(/%/g, "%25").replace(/#/g, "%23").replace(/\?/g, "%3F");
    }

    color: c ? c.lockGround : "transparent"

    Image {
        anchors.fill: parent
        visible: root.backgroundImage !== ""
        source: root.imageUrl(root.backgroundImage)
        fillMode: Image.PreserveAspectCrop
        asynchronous: true
        cache: true
    }

    // ---- edge decals matching brut's lock screen language: corners, tick ladder, stencil rail
    Repeater {
        model: 4   // token-lint: allow (four corners)
        BText {
            required property int index
            x: index % 2 === 0 ? (root.sp ? root.sp.markInset : 0) : root.width - width - (root.sp ? root.sp.markInset : 0)   // token-lint: allow (corner index)
            y: index < 2 ? (root.sp ? root.sp.markInset : 0) : root.height - height - (root.sp ? root.sp.markInset : 0)   // token-lint: allow (corner index)
            role: "mono"; size: "rail"
            color: root.c ? root.c.lockMark : "transparent"
            text: root.tk ? root.tk.codes.railMark : ""
        }
    }
    Tile {
        x: root.sp ? root.sp.markInset : 0
        anchors.verticalCenter: parent.verticalCenter
        width: root.sp ? root.sp.tickWidth : 0
        height: root.sp ? root.sp.tickLength : 0
        pattern: "railTicks"
    }
    Item {
        anchors { right: parent.right; rightMargin: root.sp ? root.sp.markInset : 0; verticalCenter: parent.verticalCenter }
        width: stencil.implicitHeight
        height: stencil.implicitWidth
        BText {
            id: stencil
            anchors.centerIn: parent
            rotation: root.tk ? root.tk.space.rail.rotation : 0
            role: "mono"; size: "rail"; spacing: "rail"
            color: root.c ? root.c.railText : "transparent"
            text: root.tk ? root.tk.codes.greeterRail : ""
        }
    }
}
