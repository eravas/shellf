pragma ComponentBehavior: Bound

import QtQuick
import Quickshell
import "common/skinmanifest.mjs" as SM

// In-bar expansion state machine and animations for Bar.qml.
// Widens the bar window once before moving, animates geometry/fade/crossfade,
// bounds compositor configure wait to 500 ms, and narrows once after collapse completes.
Scope {
    id: root
    required property int wideWidth
    required property real barWidth
    property real targetWidth: 0
    required property string motionMode
    required property var expansionCfg
    required property bool overlay

    signal widenTimedOut(string timedOutName)

    property bool wide: false
    property string name: ""             // component shown expanded (also while collapsing)
    property string phase: "idle"        // idle | widening | opening | open | closing
    property real progress: 0            // 0 collapsed .. 1 expanded (geometry)
    property real fade: 1                // panel opacity (reduced motion fades)
    property real row: 1                 // transforming module's collapsed view opacity
    property real content: 1             // transforming module's expanded content opacity
    property var widthLog: []            // [{ width, progress, phase }] per configured width
    property string notice: ""

    readonly property var easings: ({
        linear: Easing.Linear, outCubic: Easing.OutCubic, inOutCubic: Easing.InOutCubic,
        outQuad: Easing.OutQuad, inOutQuad: Easing.InOutQuad, outBack: Easing.OutBack
    })

    function plan(dir) {
        return SM.motionPlan(motionMode, expansionCfg ? expansionCfg.motion : null, dir);
    }

    function handOver(dir, pl) {
        rowFade.stop();
        contentFade.stop();
        if (!overlay) { row = 1; content = 1; return; }
        const cf = pl.crossfade;
        if (dir === "open") {
            rowFade.go(1, 0, 0, cf ? cf.rowOutMs : pl.fadeMs);
            contentFade.go(0, 1, cf ? cf.contentInDelayMs : 0, cf ? cf.contentInMs : 0);
        } else {
            contentFade.go(1, 0, 0, cf ? cf.contentOutMs : 0);
            rowFade.go(0, 1, cf ? cf.rowInDelayMs : 0, cf ? cf.rowInMs : pl.fadeMs);
        }
    }

    function widthReady() {
        const wantW = targetWidth > 0 ? targetWidth : (expansionCfg ? (expansionCfg.expansionWidth ?? wideWidth) : wideWidth);
        const minW = Math.min(wideWidth, wantW);
        return Math.abs(barWidth - wideWidth) <= 2 || barWidth >= minW;
    }

    function expandIn(targetName) {
        expAnim.stop();
        const swap = name !== "" && name !== targetName;
        name = targetName;
        if (swap) { progress = 0; fade = 1; }
        if (widthReady()) { phase = "widening"; wide = true; startExpand(); return; }
        phase = "widening";
        wide = true;
        widenDeadline.restart();
    }

    function startExpand() {
        widenDeadline.stop();
        if (phase !== "widening" && phase !== "opening" && phase !== "closing" && phase !== "open") return;
        notice = "";
        phase = "opening";
        const pl = plan("expand");
        handOver("open", pl);
        if (pl.geometryMs > 0) { expAnim.run("progress", pl.geometryMs, 1, pl.curve ?? pl.easing); return; }
        progress = 1;
        if (pl.fadeMs > 0) { fade = 0; expAnim.run("fade", pl.fadeMs, 1, pl.easing); return; }
        phase = "open";
    }

    function collapse() {
        if (name === "" || phase === "closing") return;
        widenDeadline.stop();
        if (phase === "widening") { finishCollapse(); return; }
        phase = "closing";
        const pl = plan("collapse");
        handOver("close", pl);
        if (pl.geometryMs > 0) expAnim.run("progress", pl.geometryMs, 0, pl.curve ?? pl.easing);
        else if (pl.fadeMs > 0) expAnim.run("fade", pl.fadeMs, 0, pl.easing);
        else finishCollapse();
    }

    function finishCollapse() {
        expAnim.stop();
        rowFade.stop();
        contentFade.stop();
        row = 1;
        content = 1;
        progress = 0;
        fade = 1;
        name = "";
        phase = "idle";
        wide = false;
    }

    onBarWidthChanged: {
        const last = widthLog.length > 0 ? widthLog[widthLog.length - 1].width : -1;
        if (barWidth !== last) widthLog = widthLog.concat([{ width: barWidth, progress, phase }]).slice(-16);
        if (wide && widthReady() && phase === "widening") startExpand();
    }

    SequentialAnimation {
        id: rowFade
        function go(from, to, delay, ms) {
            root.row = from;
            if (delay + ms <= 0) { root.row = to; return; }
            rowPause.duration = delay; rowAnim.from = from; rowAnim.to = to; rowAnim.duration = ms;
            start();
        }
        PauseAnimation { id: rowPause }
        NumberAnimation { id: rowAnim; target: root; property: "row" }
    }

    SequentialAnimation {
        id: contentFade
        function go(from, to, delay, ms) {
            root.content = from;
            if (delay + ms <= 0) { root.content = to; return; }
            contentPause.duration = delay; contentAnim.from = from; contentAnim.to = to; contentAnim.duration = ms;
            start();
        }
        PauseAnimation { id: contentPause }
        NumberAnimation { id: contentAnim; target: root; property: "content" }
    }

    Timer {
        id: widenDeadline
        interval: 500
        onTriggered: {
            if (root.phase !== "widening") return;
            const failedName = root.name;
            root.notice = `the compositor did not apply the wide bar within ${interval} ms; ${failedName} was not opened`;
            console.warn(`shellf bar: ${root.notice}`);
            root.finishCollapse();
            root.widenTimedOut(failedName);
        }
    }

    NumberAnimation {
        id: expAnim
        target: root
        function run(prop, ms, targetVal, curve) {
            stop();
            expAnim.property = prop;
            expAnim.duration = ms;
            expAnim.from = root[prop];
            expAnim.to = targetVal;
            if (Array.isArray(curve)) {
                expAnim.easing.type = Easing.BezierSpline;
                expAnim.easing.bezierCurve = [curve[0], curve[1], curve[2], curve[3], 1, 1];
            } else expAnim.easing.type = root.easings[curve] ?? Easing.OutCubic;
            expAnim.start();
        }
        onFinished: {
            if (root.phase === "opening") root.phase = "open";
            else if (root.phase === "closing") root.finishCollapse();
        }
    }
}
