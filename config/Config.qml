import QtQuick
import Quickshell
import Quickshell.Io
import "../model/lib"
import "parse.mjs" as P
import "defaults.mjs" as D

// Reads the one config file, live. Keeps the last good config on a parse failure.
// `values` is what the rest of the shell reads; `status` feeds the config contract.
Scope {
    id: root

    // SHELLF_CONFIG overrides the path (used by the test harness).
    readonly property string path: {
        const override = Quickshell.env("SHELLF_CONFIG");
        if (override) return override;
        const base = Quickshell.env("XDG_CONFIG_HOME") || (Quickshell.env("HOME") + "/.config");
        return base + "/shellf/config.json";
    }

    property var values: D.DEFAULTS
    property var status: ({ status: "loading", path: root.path })
    // True once the file was read or found missing, so bars never start on stale defaults.
    property bool ready: false
    property bool haveGood: false

    function apply(text) {
        const r = P.parseConfig(text);
        if (!r.ok) {
            // Keep `values` as they are: the last good config, or defaults at startup.
            status = { status: "parseError", path, parseError: r.parseError, errors: [], usingLastGood: haveGood };
            console.warn(`shellf config: parse error in ${path}: ${r.parseError}`);
        } else {
            values = r.config;
            haveGood = true;
            status = { status: "ok", path, errors: r.errors, notices: r.notices };
            for (const e of r.errors) console.warn(`shellf config: ${e.key}: ${e.message}`);
            for (const n of r.notices) console.info(`shellf config: ${n.key}: ${n.message}`);
        }
        ready = true;
    }

    // FileView watches the file and its parent directory, so a config file created later is
    // noticed, but only if that directory already exists. While the directory is missing,
    // watch it as a path of its own: FileView then watches *its* parent (e.g. ~/.config) and
    // fires fileChanged when the directory appears. We then rebuild the config watcher
    // (toggling watchChanges recreates it) and reload. One level only: if the parent is
    // missing too, a restart is needed.
    readonly property string dir: { const i = path.lastIndexOf("/"); return i > 0 ? path.substring(0, i) : i === 0 ? "/" : "."; }
    FileView {
        id: dirWatch
        path: root.dir
        printErrors: false
        property bool dirMissing: false
        watchChanges: root.status.status === "missing" && dirMissing
        // Loading a directory fails with NotAFile when it exists, FileNotFound when it doesn't.
        onLoadFailed: error => dirMissing = (error === FileViewError.FileNotFound)
        onFileChanged: {
            dirMissing = false;
            file.watchChanges = false;
            file.watchChanges = true;
            file.reload();
        }
    }

    // Where the path leads if it is a link (dotfiles links it into its repo). A FileView watches the
    // link's own folder, so a file replaced at the other end (git checkout, an editor that renames)
    // would go unseen: this one watches there.
    property string target: ""
    Command { id: resolve }
    FileView {
        path: root.target !== root.path ? root.target : ""
        watchChanges: path !== ""
        printErrors: false
        onFileChanged: file.reload()
    }
    // A file being replaced is missing for a moment. One that was there gets a second look before
    // the defaults apply, or the whole bar would jump to them and back.
    Timer {
        id: secondLook
        interval: 500
        onTriggered: file.reload()
    }
    property bool lookedTwice: false

    FileView {
        id: file
        path: root.path
        watchChanges: true
        printErrors: false
        onFileChanged: reload()
        onLoaded: {
            secondLook.stop();
            root.lookedTwice = false;
            root.apply(text());
            resolve.run(["readlink", "-f", "--", root.path], r => { if (r.code === 0) root.target = r.out.trim(); });
        }
        onLoadFailed: error => {
            if (error === FileViewError.FileNotFound && root.haveGood && !root.lookedTwice) {
                root.lookedTwice = true;
                secondLook.restart();
                return;
            }
            if (error === FileViewError.FileNotFound) {
                root.values = D.DEFAULTS;
                root.haveGood = false;
                root.status = { status: "missing", path: root.path, errors: [] };
            } else {
                root.status = { status: "parseError", path: root.path, errors: [],
                    parseError: FileViewError.toString(error), usingLastGood: root.haveGood };
            }
            root.ready = true;
        }
    }
}
