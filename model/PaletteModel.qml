import QtQuick
import Quickshell
import Quickshell.Io
import "lib"
import "palette.mjs" as P

// appearance.palette "wallpaper": runs lib/gen-wallpaper-tokens.mjs on the wallpaper. It writes
// $XDG_STATE_HOME/shellf/tokens.json, the design with the picture's colours, which TokenLoader then
// uses and everything that follows the theme is written from. (An installed shellf's own tokens.json
// is root's, so the one that changes with the wallpaper is the user's.) A picture with a
// <name>-tokens.json beside it has a curated theme: the script takes the tokens from there. Made again
// when the wallpaper, that file, appearance.harmony or the design changes, or on request (`shellf palette`). "tokens": the file is
// removed and the design's own colours are back.
Scope {
    id: root
    required property string mode         // config.appearance.palette
    required property string harmony      // config.appearance.harmony
    required property string basePath     // the design: shellf's tokens.json (or $SHELLF_TOKENS_PATH)
    required property string stateDir
    required property int processMs
    property bool enabled: false          // the config has been read, the state folder is there
    property string wallpaper: ""         // the current one's path, "" while unknown or none
    signal changed()                      // the file has other colours now (or is gone)

    readonly property string path: stateDir !== "" ? `${stateDir}/tokens.json` : ""
    readonly property string script: Qt.resolvedUrl("lib/gen-wallpaper-tokens.mjs").toString().replace(/^file:\/\//, "")
    readonly property bool on: mode === "wallpaper"
    property string image: ""             // what the colours are from, or are being made from
    property string next: ""              // asked for while another was being made
    property string themeText: ""         // the curated theme beside `image`, "" if there is none
    property string lastError: ""
    readonly property var value: ({ mode, image: on ? image : "", curated: on && themeText !== "" ? theme.path : "", lastError })

    // force: also when the file on disk was made from this very picture.
    function refresh(from, force) {
        if (!enabled || path === "") return "not ready yet";
        if (!on) return 'appearance.palette is "tokens"';
        const want = from || wallpaper;
        if (want === "") return "no wallpaper to take colours from";
        if (gen.busy) { next = want; return ""; }
        image = want;
        lastError = "";
        themeText = theme.text();
        const made = { image, harmony, from: P.fingerprint(base.text()), curated: themeText !== "" ? P.fingerprint(themeText) : "" };
        if (!force && P.isCurrent(out.text(), made)) return "";
        gen.run(["node", script, want, "--harmony", harmony, "--from", basePath, "--tokens", path, "--write", "--json"], r => {
            if (r.code !== 0) {
                root.lastError = r.timedOut ? `no colours from ${want} within ${gen.ms} ms` : r.err.trim().split("\n").pop() || `no colours from ${want} (exit ${r.code})`;
                console.warn(`shellf palette: ${root.lastError}`);
            }
            if (r.code !== 0 && root.wallpaper !== "") root.image = root.wallpaper;   // not the one asked for by hand
            out.reload();
            if (!root.on) { root.clear(); return; }   // switched off meanwhile
            if (r.code === 0) root.changed();
            const n = root.next;
            root.next = "";
            if (n !== "") root.refresh(n, true);
        });
        return "";
    }
    function clear() {
        next = "";
        if (gen.busy || out.text() === "") return;   // busy: its end comes back here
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
    onHarmonyChanged: Qt.callLater(settle)
    onWallpaperChanged: if (wallpaper !== "") Qt.callLater(settle)

    // blockAllReads: after reload(), text() waits for the new text (blockLoading alone gives the old one).
    FileView { id: base; path: root.basePath; blockAllReads: true; printErrors: false; watchChanges: true; onFileChanged: { reload(); Qt.callLater(root.settle); } }
    FileView {   // also notices one that appears, or goes
        id: theme
        path: root.on ? P.curatedPath(root.image) : ""
        blockAllReads: true; printErrors: false; watchChanges: true
        onFileChanged: { reload(); Qt.callLater(root.refresh, root.image, false); }
    }
    FileView { id: out; path: root.path; blockAllReads: true; printErrors: false }
    Command { id: gen; ms: Math.max(root.processMs, 20000) }   // a large picture from a slow disk
    Command { id: rm; ms: root.processMs }
}
