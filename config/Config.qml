import QtQuick
import Quickshell
import Quickshell.Io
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
            status = { status: "ok", path, errors: r.errors };
            for (const e of r.errors) console.warn(`shellf config: ${e.key}: ${e.message}`);
        }
        ready = true;
    }

    FileView {
        id: file
        path: root.path
        watchChanges: true
        printErrors: false
        onFileChanged: reload()
        onLoaded: root.apply(text())
        onLoadFailed: error => {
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
