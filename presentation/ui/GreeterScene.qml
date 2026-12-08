pragma ComponentBehavior: Bound

import QtQuick

// Pure, contract-free greeter backdrop. Receives only primitive clock/phase/backdrop inputs.
SurfaceFill {
    id: root
    property int hours: 0
    property int minutes: 0
    property string phase: "idle"
    property string backgroundImage: ""

    readonly property var tk: Tokens.ok ? Tokens.t : null
    readonly property var c: tk ? tk.color : null

    function imageUrl(p) {
        if (typeof p !== "string" || !p.startsWith("/")) return "";
        return "file://" + p.replace(/%/g, "%25").replace(/#/g, "%23").replace(/\?/g, "%3F");
    }

    fillColor: c ? c.lockGround : "transparent"
    pattern: tk ? tk.decor.greeterBackdropPattern : "none"
    patternColor: c ? c.decorMark : "transparent"

    Image {
        anchors.fill: parent
        visible: root.backgroundImage !== "" && status === Image.Ready
        source: root.imageUrl(root.backgroundImage)
        fillMode: Image.PreserveAspectCrop
        asynchronous: true
        cache: true
    }
}
