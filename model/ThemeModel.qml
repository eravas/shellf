import QtQuick
import Quickshell
import Quickshell.Io
import "lib"
import "externalThemes.mjs" as ET

// Runtime light/dark colour scheme toggle and external theme generator. Restores the
// persisted choice from stateDir/theme.json (else appearance.scheme in config.json),
// regenerates managed external theme configs (qt6ct, swaylock, swaync, fuzzel) from the
// active skin's externalThemePath on startup/skin-switch/reload/resync, updates
// freedesktop/GTK color-scheme via gsettings, and syncs via lib/sync-theme.sh.
Scope {
    id: root
    required property string defaultScheme
    required property int processMs
    property string externalThemePath: ""
    property string stateDir: ""
    property bool enabled: false
    property bool dryRun: false

    property string scheme: defaultScheme || "dark"
    property string lastError: ""
    property var last: null

    property string savedScheme: ""
    property bool savedRead: false
    property bool tokensReady: false
    property var tokensRaw: null
    property string tokensProblem: ""
    property bool startupSynced: false
    property bool pendingResync: false

    readonly property string syncScript: decodeURIComponent(Qt.resolvedUrl("lib/sync-theme.sh").toString().replace(/^file:\/\//, ""))

    function syncSchemeFor(s) {
        return s === "dark" || s === "light" ? s : "";
    }

    function persistScheme(next) {
        if (dryRun || stateDir === "") return;
        const ext = syncSchemeFor(next);
        if (!ext) return;
        savedScheme = ext;
        themeStore.setText(ET.themeStateText(ext));
    }

    function maybeStartupSync() {
        if (!enabled || (!tokensReady && externalThemePath !== "") || (!savedRead && stateDir !== "") || startupSynced) return;
        startupSynced = true;
        scheme = savedScheme !== "" ? savedScheme : (defaultScheme || "dark");
        const ext = syncSchemeFor(scheme);
        if (!dryRun && ext) themeWriter.submit({ scheme: ext, regen: externalThemePath !== "" });
    }

    onEnabledChanged: maybeStartupSync()

    onExternalThemePathChanged: {
        tokensRaw = null;
        tokensProblem = "";
        if (externalThemePath === "") {
            tokensReady = true;
            maybeStartupSync();
            return;
        }
        tokensReady = false;
        if (startupSynced) pendingResync = true;
    }

    onDefaultSchemeChanged: {
        if (!startupSynced) {
            if (savedScheme === "") scheme = defaultScheme || "dark";
            return;
        }
        const next = defaultScheme || "dark";
        scheme = next;
        persistScheme(next);
        const ext = syncSchemeFor(next);
        if (enabled && !dryRun && ext) themeWriter.submit({ scheme: ext, regen: true });
    }

    readonly property var value: ({ scheme, lastError, last, dryRun })

    function applyScheme(next, actionId) {
        scheme = next;
        lastError = "";
        last = { action: actionId, scheme: next };
        if (dryRun) {
            console.info(`shellf theme (dry run): ${actionId} → ${next}`);
            return "";
        }
        persistScheme(next);
        themeWriter.submit({ scheme: next, regen: false });
        return "";
    }

    function resync() {
        lastError = "";
        last = { action: "sync", scheme };
        if (dryRun) {
            console.info(`shellf theme (dry run): sync → ${scheme}`);
            return true;
        }
        if (externalThemePath === "") {
            const ext = syncSchemeFor(scheme);
            if (ext) themeWriter.submit({ scheme: ext, regen: false });
            return true;
        }
        pendingResync = true;
        tokensReady = false;
        tokensFile.reload();
        return true;
    }

    function act(id, arg) {
        if (id === "toggle") return applyScheme(scheme === "dark" ? "light" : "dark", id);
        if (id === "set" && arg && (arg.scheme === "light" || arg.scheme === "dark")) {
            return applyScheme(arg.scheme, id);
        }
        return `unknown theme action ${id}`;
    }

    FileView {
        id: themeStore
        path: root.enabled && root.stateDir !== "" ? `${root.stateDir}/theme.json` : ""
        printErrors: false
        atomicWrites: true
        watchChanges: false
        onLoaded: {
            root.savedScheme = ET.parseThemeState(text());
            root.savedRead = true;
            root.maybeStartupSync();
        }
        onLoadFailed: (error) => {
            if (error !== FileViewError.FileNotFound)
                console.warn(`shellf theme: cannot read ${path} (FileViewError ${error}); using appearance.scheme`);
            root.savedRead = true;
            root.maybeStartupSync();
        }
        onSaveFailed: (error) => {
            root.lastError = `cannot save theme to ${path} (FileViewError ${error})`;
            console.warn(`shellf theme: ${root.lastError}`);
        }
    }

    FileView {
        id: tokensFile
        path: root.externalThemePath
        watchChanges: false
        printErrors: false
        onLoaded: {
            try {
                root.tokensRaw = JSON.parse(text());
                root.tokensProblem = "";
            } catch (e) {
                root.tokensRaw = null;
                root.tokensProblem = "external theme file unreadable";
            }
            root.tokensReady = true;
            if (root.pendingResync) {
                root.pendingResync = false;
                const ext = root.syncSchemeFor(root.scheme);
                if (!root.dryRun && ext) themeWriter.submit({ scheme: ext, regen: true });
            } else {
                root.maybeStartupSync();
            }
        }
        onLoadFailed: {
            if (root.externalThemePath === "") return;
            root.tokensRaw = null;
            root.tokensProblem = "external theme file unreadable";
            root.tokensReady = true;
            if (root.pendingResync) {
                root.pendingResync = false;
                const ext = root.syncSchemeFor(root.scheme);
                if (!root.dryRun && ext) themeWriter.submit({ scheme: ext, regen: true });
            } else {
                root.maybeStartupSync();
            }
        }
    }

    LatestWins {
        id: themeWriter
        writer: (req, done) => {
            const pref = req.scheme === "dark" ? "prefer-dark" : "prefer-light";
            let argv = ["sh", root.syncScript, req.scheme];
            let stdinBundle;
            let tErr = "";
            if (req.regen) {
                if (root.tokensRaw !== null) {
                    const res = ET.serializeBundle(root.tokensRaw);
                    if (res.ok) {
                        argv = ["sh", root.syncScript, req.scheme, "--regen"];
                        stdinBundle = res.bundle;
                    } else {
                        tErr = res.error;
                    }
                } else if (root.tokensProblem !== "") {
                    tErr = root.tokensProblem;
                }
            }
            const runSync = (gErr) => {
                if (!syncCmd.run(argv, sr => {
                    const sErr = (sr.code === 0 && !sr.timedOut) ? ""
                        : (sr.timedOut ? `sync-theme timed out after ${root.processMs} ms`
                            : (sr.err || "").trim() || `sync-theme exited ${sr.code}`);
                    const combined = [tErr, gErr, sErr].filter(Boolean).join("; ");
                    root.lastError = combined;
                    if (combined) console.warn(`shellf theme: ${combined}`);
                    done();
                }, stdinBundle)) {
                    const combined = [tErr, gErr].filter(Boolean).join("; ");
                    root.lastError = combined;
                    if (combined) console.warn(`shellf theme: ${combined}`);
                    done();
                }
            };
            if (!cmd.run(["gsettings", "set", "org.gnome.desktop.interface", "color-scheme", pref], r => {
                const gErr = (r.code === 0 && !r.timedOut) ? ""
                    : (r.timedOut ? `gsettings timed out after ${root.processMs} ms`
                        : (r.err || "").trim() || `gsettings exited ${r.code}`);
                runSync(gErr);
            })) runSync("");
        }
    }
    Command { id: cmd; ms: root.processMs }
    Command { id: syncCmd; ms: root.processMs }
}
