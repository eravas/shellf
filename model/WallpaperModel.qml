pragma ComponentBehavior: Bound

import QtQuick
import Qt.labs.folderlistmodel
import Quickshell
import Quickshell.Io
import "lib"
import "wallpaper.mjs" as W

// The wallpaper switcher (Stage 10f). awww-daemon (the session's awww.service) displays the
// wallpaper; this model only chooses it and tells awww.
//   - The images: every file in the folder with an image extension (wallpaper.mjs), watched
//     (FolderListModel: event-driven, no polling), sorted by name.
//   - The selection: saved in $XDG_STATE_HOME/shellf/wallpaper.json (atomic) when it is
//     switched; the saved one while it is still in the folder, else the first by name.
//   - awww: once listed, `awww query` (bounded) says what each output shows; only if that
//     isn't the selection is `awww img` sent, so a shellf restart replays no transition.
//     awww-daemon restores its own last image at login, before shellf is up. A daemon that
//     isn't up yet is asked again (5 tries, 2 s apart), then the contract says so.
// dryRun doesn't apply: a wallpaper isn't a system service. Tests put a recording `awww`
// on PATH and their own folder in SHELLF_WALLPAPER_DIR.
Scope {
    id: root
    required property var cfg          // config.wallpaper: { dir, transition, durationMs, resize }
    required property string stateDir
    required property int processMs
    property bool enabled: false       // the config has been read
    property bool dryRun: false

    readonly property string lockBgScript: decodeURIComponent(Qt.resolvedUrl("lib/sync-lock-bg.sh").toString().replace(/^file:\/\//, ""))

    readonly property string dir: W.resolveDir(cfg.dir, {
        HOME: Quickshell.env("HOME") ?? "",
        XDG_CONFIG_HOME: Quickshell.env("XDG_CONFIG_HOME") ?? "",
        SHELLF_WALLPAPER_DIR: Quickshell.env("SHELLF_WALLPAPER_DIR") ?? "",
    })
    property var images: []
    property bool listed: false
    property string saved: ""
    property bool savedRead: false
    readonly property string current: W.choose(images, saved)
    readonly property string currentPath: current === "" ? "" : W.joinPath(dir, current)
    // awww: "unknown" until asked, "up", or what is wrong ("awww is not installed",
    // "awww-daemon is not running" after the retries).
    property string daemon: "unknown"
    property string lastError: ""
    property var last: null

    readonly property var value: {
        if (!enabled || !listed || !savedRead) return { status: "loading" };
        if (daemon !== "unknown" && daemon !== "up") return { status: "unavailable", error: daemon, dir, images, current };
        return { status: "ready", dir, images, current, lastError, last };
    }

    // ---- The folder.
    FolderListModel {
        id: folder
        folder: root.enabled ? `file://${root.dir.replace(/%/g, "%25").replace(/#/g, "%23").replace(/\?/g, "%3F")}` : ""
        nameFilters: W.NAME_FILTERS
        showDirs: false
        showDotAndDotDot: false
        showHidden: false
        caseSensitive: false
        onStatusChanged: root.relist()
        onCountChanged: root.relist()
    }
    Connections {   // a rename keeps the count: rows go and come
        target: folder
        function onRowsInserted() { root.relist(); }
        function onRowsRemoved() { root.relist(); }
        function onModelReset() { root.relist(); }
    }
    function relist() {
        if (folder.status === FolderListModel.Loading) return;
        const names = [];
        for (let i = 0; i < folder.count; i++) names.push(folder.get(i, "fileName"));
        const sorted = W.sortImages(names);
        if (JSON.stringify(sorted) !== JSON.stringify(images)) images = sorted;
        listed = true;
    }
    onDirChanged: { listed = false; if (!enabled) images = []; }

    // ---- The saved selection.
    FileView {
        id: store
        path: root.enabled && root.stateDir !== "" ? `${root.stateDir}/wallpaper.json` : ""
        onPathChanged: if (path === "" && root.enabled) root.savedRead = true
        printErrors: false
        atomicWrites: true
        watchChanges: false
        onLoaded: { root.saved = W.parseState(text()); root.savedRead = true; }
        onLoadFailed: (error) => {
            if (error !== FileViewError.FileNotFound) console.warn(`shellf wallpaper: cannot read ${path} (FileViewError ${error}); starting from the first image`);
            root.savedRead = true;
        }
        onSaveFailed: (error) => { root.lastError = `cannot save the selection to ${path} (FileViewError ${error})`; }
    }

    // ---- awww.
    onCurrentPathChanged: ensureShown()
    onValueChanged: if (value.status === "ready" && daemon === "unknown") ensureShown()
    property int tries: 0
    property bool again: false   // asked while a command was in flight: run once it ends
    function settle() { if (again) { again = false; ensureShown(); } }
    function ensureShown() {
        if (!enabled || !listed || !savedRead) return;
        if (query.busy || img.busy) { again = true; return; }
        const want = currentPath;
        query.run(["awww", "query"], r => {
            if (r.code === 0 && !r.timedOut) {
                retry.stop();
                root.daemon = "up";
                root.tries = 0;
                const parsed = W.parseQuery(r.out);
                if (want !== root.currentPath) { root.again = true; root.settle(); return; }
                if (want === "") {
                    if (!W.showingColor(parsed, "000000")) root.showClear();
                    else { root.syncLockBg(""); root.settle(); }
                    return;
                }
                if (!W.showing(parsed, want)) root.show(want);
                else { root.syncLockBg(want); root.settle(); }
                return;
            }
            const why = W.describeFailure(r);
            if (why === "awww-daemon is not running" && root.tries < 5) {   // not up yet at login
                root.tries++;
                retry.restart();
                return;
            }
            root.daemon = why;
            if (want !== "") console.warn(`shellf wallpaper: ${why}`);
            else console.info(`shellf wallpaper: ${why}`);
            root.settle();
        });
    }
    Timer { id: retry; interval: 2000; onTriggered: root.ensureShown() }

    function syncLockBg(path) {
        if (dryRun) return;
        lockBgWriter.submit(path || "");
    }

    LatestWins {
        id: lockBgWriter
        writer: (target, done) => {
            const argv = target === ""
                ? ["sh", root.lockBgScript, "--clear"]
                : ["sh", root.lockBgScript, target];
            if (!lockBgCmd.run(argv, r => {
                if (r.code !== 0 || r.timedOut) {
                    const msg = r.timedOut
                        ? `sync-lock-bg timed out after ${lockBgCmd.ms} ms`
                        : (r.err || "").trim() || `sync-lock-bg exited ${r.code}`;
                    console.warn(`shellf wallpaper: ${msg}`);
                }
                done();
            })) {
                done();
            }
        }
    }

    function show(path) {
        runAwww(W.imgArgv(path, root.cfg), path);
    }
    function showClear() {
        runAwww(W.clearArgv(), "");
    }
    function runAwww(argv, lockPath) {
        img.run(argv, r => {
            if (r.code === 0 && !r.timedOut) {
                root.lastError = "";
                root.syncLockBg(lockPath);
            } else {
                const why = W.describeFailure(r);
                if (why === "awww is not installed" || why === "awww-daemon is not running") root.daemon = why;
                else root.lastError = why;
                console.warn(`shellf wallpaper: ${why}`);
            }
            root.settle();
        });
    }

    // setWallpaper saves the choice; the change of currentPath sends it (ensureShown).
    // retry (offered while awww is unavailable) asks the daemon again: no timer polls it.
    function act(id, arg) {
        if (id === "retry") { daemon = "unknown"; tries = 0; ensureShown(); return ""; }
        if (id !== "setWallpaper") return `unknown wallpaper action ${id}`;
        lastError = "";
        last = { action: id, name: arg.name };
        saved = arg.name;
        store.setText(W.stateText(arg.name));
        return "";
    }

    Command { id: query; ms: root.processMs }
    Command { id: img; ms: root.processMs }
    Command { id: lockBgCmd; ms: Math.max(root.processMs, 15000) }
}
