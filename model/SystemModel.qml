pragma ComponentBehavior: Bound

import QtQuick
import Quickshell
import Quickshell.Io
import "lib"
import "metrics.mjs" as M

// The system tile: whether it is expanded (kept in stateDir/system.json) and, only while it is,
// CPU and memory every 2 s and the root file system every minute. Collapsed, nothing runs.
Scope {
    id: root
    required property int processMs
    property string stateDir: ""
    property bool stateDirReady: true
    property bool dryRun: false

    property bool expanded: false
    property var cpu: null
    property var memory: null
    property var disk: null
    property string error: ""
    property var lastStat: null
    property int ticks: 0

    readonly property var value: ({ expanded, cpu, memory, disk, error })

    function act(id, arg) {
        if (id !== "toggle") return `unknown system action ${id}`;
        expanded = !expanded;
        if (stateDir !== "" && stateDirReady && !dryRun) store.setText(JSON.stringify({ expanded }) + "\n");
        return "";
    }

    onExpandedChanged: {
        lastStat = null;
        ticks = 0;
        if (expanded) sample();
        else cpu = null;
    }
    function sample() {
        stat.reload();
        const s = M.parseStat(stat.text());
        cpu = M.cpuPercent(lastStat, s) ?? cpu;
        lastStat = s;
        mem.reload();
        memory = M.memPercent(mem.text());
        error = !s || memory === null ? "cannot read /proc/stat or /proc/meminfo" : "";
        if (ticks % 30 === 0) df.run(["df", "-P", "/"], r => {
            root.disk = r.code === 0 && !r.timedOut ? M.diskPercent(r.out) : null;
            if (root.disk === null) root.error = r.timedOut ? `df: no answer within ${df.ms} ms` : `df: ${r.err || "exit " + r.code}`;
        });
        ticks++;
    }

    // The first CPU figure needs two readings, so the second one comes soon.
    Timer {
        interval: root.ticks < 2 ? 400 : 2000
        repeat: true   // rest-ok: only while the system tile is expanded
        running: root.expanded
        onTriggered: root.sample()
    }
    Command { id: df; ms: root.processMs }
    FileView { id: stat; path: "/proc/stat"; blockLoading: true; blockAllReads: true; printErrors: false; watchChanges: false }
    FileView { id: mem; path: "/proc/meminfo"; blockLoading: true; blockAllReads: true; printErrors: false; watchChanges: false }
    FileView {
        id: store
        path: root.stateDir !== "" ? `${root.stateDir}/system.json` : ""
        blockLoading: true
        printErrors: false
        atomicWrites: true
        watchChanges: false
        onSaveFailed: (e) => console.warn(`shellf system: cannot save ${path} (FileViewError ${e})`)
    }
    Component.onCompleted: {
        if (stateDir === "") return;
        try { expanded = JSON.parse(store.text()).expanded === true; } catch (e) { /* none saved yet */ }
    }
}
