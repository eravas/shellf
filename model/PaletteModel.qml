import QtQuick
import Quickshell
import Quickshell.Io
import "lib"
import "palette.mjs" as P

// appearance.palette "wallpaper": tokens.json with the wallpaper's colours, written to
// $XDG_STATE_HOME/shellf/tokens.json, which TokenLoader then prefers and everything that follows
// the theme is written from. Made again when the wallpaper or shellf's own tokens.json changes, or
// on request (`shellf palette`). "tokens": that file is removed and the shipped colours are back.
// Only a picture's colours are read (ColorQuantizer: 64 of about equal share), never its path's
// meaning; palette.mjs decides what becomes of them.
Scope {
    id: root
    required property string mode         // config.appearance.palette
    required property string basePath     // the design: shellf's tokens.json (or $SHELLF_TOKENS_PATH)
    required property string stateDir
    required property int processMs
    property bool enabled: false          // the config has been read, the state folder is there
    property string wallpaper: ""         // the current one's path, "" while unknown or none
    signal changed()                      // the file has other colours now (or is gone)

    readonly property string path: stateDir !== "" ? `${stateDir}/tokens.json` : ""
    readonly property bool on: mode === "wallpaper"
    property string image: ""             // what is being read
    property string lastError: ""
    readonly property var value: ({ mode, image: on ? image : "", lastError })

    function made() { return { image, from: P.fingerprint(base.text()) }; }
    // force: also when the file on disk was made from this very picture.
    function refresh(from, force) {
        if (!enabled || path === "") return "not ready yet";
        if (!on) return 'appearance.palette is "tokens"';
        const want = from || wallpaper;
        if (want === "") return "no wallpaper to take colours from";
        image = want;
        if (!force && P.isCurrent(out.text(), made())) return "";
        lastError = "";
        quantizer.source = "";
        quantizer.source = `file://${want.split("/").map(encodeURIComponent).join("/")}`;
        deadline.restart();
        return "";
    }
    function clear() {
        deadline.stop();
        if (out.text() === "") return;
        rm.run(["rm", "-f", "--", path], () => { out.reload(); root.changed(); });
    }
    function settle() {
        if (!enabled) return;
        if (on) refresh("", false);
        else clear();
    }
    // Deferred: a change handler runs before the bindings (`on`) that follow the same change.
    onEnabledChanged: Qt.callLater(settle)
    onModeChanged: Qt.callLater(settle)
    onWallpaperChanged: if (wallpaper !== "") Qt.callLater(settle)

    ColorQuantizer {
        id: quantizer
        depth: 6
        rescaleSize: 96
        onColorsChanged: {
            if (colors.length === 0 || !root.on) return;
            deadline.stop();
            let raw = null;
            try { raw = JSON.parse(base.text()); } catch (e) { root.lastError = "tokens.json unreadable"; return; }
            const t = P.paletteTokens(raw, Array.from(colors).map(String), root.made());
            if (t === null) { root.lastError = `no colours in ${root.image}`; return; }
            out.setText(JSON.stringify(t, null, 2) + "\n");
        }
    }
    // The quantizer says nothing about a file it can't read.
    Timer {
        id: deadline
        interval: root.processMs
        onTriggered: { root.lastError = `no colours from ${root.image} within ${interval} ms`; console.warn(`shellf palette: ${root.lastError}`); }
    }
    FileView { id: base; path: root.basePath; blockLoading: true; printErrors: false; watchChanges: true; onFileChanged: { reload(); Qt.callLater(root.settle); } }
    FileView {
        id: out
        path: root.path
        blockLoading: true
        printErrors: false
        atomicWrites: true
        onSaved: root.changed()
        onSaveFailed: (error) => { root.lastError = `cannot write ${path} (FileViewError ${error})`; console.warn(`shellf palette: ${root.lastError}`); }
    }
    Command { id: rm; ms: root.processMs }
}
