import QtQuick
import Quickshell
import Quickshell.Io
import "lib"
import "externalThemes.mjs" as ET

// Runtime light/dark colour scheme toggle and external theme generator. Restores the
// persisted choice from stateDir/theme.json (else appearance.scheme in config.json),
// regenerates managed external theme configs (qt6ct, swaylock, rofi, waybar) from the
// active skin's externalThemePath on startup/skin-switch/reload/resync, updates
// freedesktop/GTK color-scheme via gsettings, and syncs via lib/sync-theme.sh.
Scope {
    id: root
    required property string defaultScheme
    required property int processMs
    property string externalThemePath: ""
    property string stateDir: ""
    property bool stateDirReady: true
    property string pendingSaveText: ""
    property bool enabled: false
    property bool dryRun: false

    property string scheme: defaultScheme || "dark"
    property string saveError: ""
    property string syncError: ""
    readonly property string lastError: [saveError, syncError].filter(Boolean).join("; ")
    property var last: null

    property string savedScheme: ""
    property bool savedRead: false
    property bool userToggled: false
    property string loadedThemePath: ""
    readonly property bool tokensReady: externalThemePath === "" || loadedThemePath === externalThemePath
    property var tokensRaw: null
    property string tokensProblem: ""
    property bool startupSynced: false
    property bool pendingResync: false
    property bool pendingRegen: false
    property bool storeBooted: false
    property bool gsettingsWarned: false

    readonly property string syncScript: decodeURIComponent(Qt.resolvedUrl("lib/sync-theme.sh").toString().replace(/^file:\/\//, ""))

    function syncSchemeFor(s) {
        return s === "dark" || s === "light" ? s : "";
    }

    function persistScheme(next) {
        if (dryRun || stateDir === "") return;
        const ext = syncSchemeFor(next);
        if (!ext) return;
        savedScheme = ext;
        saveError = "";
        const txt = ET.themeStateText(ext);
        if (!stateDirReady) {
            pendingSaveText = txt;
            return;
        }
        pendingSaveText = "";
        themeStore.setText(txt);
    }

    onStateDirReadyChanged: {
        if (stateDirReady && pendingSaveText !== "" && !dryRun && stateDir !== "") {
            const txt = pendingSaveText;
            pendingSaveText = "";
            themeStore.setText(txt);
        }
    }

    function submitTheme(ext, regen) {
        if (!ext || !enabled) return;
        pendingRegen = pendingRegen || regen;
        themeWriter.submit({ scheme: ext, regen: pendingRegen });
    }

    function maybeStartupSync() {
        if (!enabled || !tokensReady || (!savedRead && stateDir !== "") || startupSynced) return;
        startupSynced = true;
        scheme = userToggled ? scheme : (savedScheme !== "" ? savedScheme : (defaultScheme || "dark"));
        const regen = pendingResync || externalThemePath !== "";
        pendingResync = false;
        const ext = syncSchemeFor(scheme);
        if (!dryRun && ext) submitTheme(ext, regen);
    }

    onEnabledChanged: maybeStartupSync()

    onExternalThemePathChanged: {
        tokensRaw = null;
        tokensProblem = "";
        if (externalThemePath === "") {
            maybeStartupSync();
            return;
        }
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
        if (enabled && !dryRun && ext) submitTheme(ext, true);
    }

    readonly property var value: ({ scheme, lastError, last, dryRun })

    function applyScheme(next, actionId) {
        userToggled = true;
        scheme = next;
        syncError = "";
        last = { action: actionId, scheme: next };
        if (dryRun) {
            console.info(`shellf theme (dry run): ${actionId} → ${next}`);
            return "";
        }
        if (!enabled) return "";
        persistScheme(next);
        submitTheme(next, false);
        return "";
    }

    function resync() {
        syncError = "";
        last = { action: "sync", scheme };
        if (dryRun) {
            console.info(`shellf theme (dry run): sync → ${scheme}`);
            return true;
        }
        if (!enabled || !startupSynced) {
            pendingResync = true;
            if (externalThemePath !== "") {
                loadedThemePath = "";
                tokensFile.reload();
            }
            return true;
        }
        if (externalThemePath === "") {
            const ext = syncSchemeFor(scheme);
            if (ext) submitTheme(ext, false);
            return true;
        }
        pendingResync = true;
        loadedThemePath = "";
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
        path: root.stateDir !== "" ? `${root.stateDir}/theme.json` : ""
        blockLoading: true
        printErrors: false
        atomicWrites: true
        watchChanges: false
        onLoaded: {
            if (!root.storeBooted) return;
            root.savedScheme = ET.parseThemeState(text());
            root.savedRead = true;
            root.maybeStartupSync();
        }
        onLoadFailed: (error) => {
            if (error !== FileViewError.FileNotFound)
                console.warn(`shellf theme: cannot read ${path} (FileViewError ${error}); using appearance.scheme`);
            if (!root.storeBooted) return;
            root.savedRead = true;
            root.maybeStartupSync();
        }
        onSaveFailed: (error) => {
            root.saveError = `cannot save theme to ${path} (FileViewError ${error})`;
            console.warn(`shellf theme: ${root.saveError}`);
        }
    }

    Component.onCompleted: {
        if (root.stateDir !== "") {
            const t = themeStore.text();
            if (t !== "") {
                const s = ET.parseThemeState(t);
                if (s !== "") {
                    savedScheme = s;
                    scheme = s;
                }
            }
            savedRead = true;
        }
        storeBooted = true;
        maybeStartupSync();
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
            root.loadedThemePath = path;
            if (!root.startupSynced) {
                root.maybeStartupSync();
            } else if (root.pendingResync) {
                root.pendingResync = false;
                const ext = root.syncSchemeFor(root.scheme);
                if (!root.dryRun && ext) root.submitTheme(ext, true);
            }
        }
        onLoadFailed: {
            if (root.externalThemePath === "") return;
            root.tokensRaw = null;
            root.tokensProblem = "external theme file unreadable";
            root.loadedThemePath = path;
            if (!root.startupSynced) {
                root.maybeStartupSync();
            } else if (root.pendingResync) {
                root.pendingResync = false;
                const ext = root.syncSchemeFor(root.scheme);
                if (!root.dryRun && ext) root.submitTheme(ext, true);
            }
        }
    }

    LatestWins {
        id: themeWriter
        writer: (req, done) => {
            const regen = !!req.regen || root.pendingRegen;
            root.pendingRegen = false;
            const pref = req.scheme === "dark" ? "prefer-dark" : "prefer-light";
            let argv = ["sh", root.syncScript, req.scheme];
            let stdinBundle;
            let tErr = "";
            if (regen) {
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
            let pending = 2;
            let gErr = "";
            let sErr = "";
            const finishOne = () => {
                pending--;
                if (pending > 0) return;
                const combined = [tErr, gErr, sErr].filter(Boolean).join("; ");
                root.syncError = combined;
                if (combined) console.warn(`shellf theme: ${combined}`);
                done();
            };
            if (!cmd.run(["gsettings", "set", "org.gnome.desktop.interface", "color-scheme", pref], r => {
                const rawErr = (r.err || "").trim();
                if (r.code !== 0 && r.code !== 127 && !/No such schema/i.test(rawErr)) {
                    gErr = r.timedOut ? `gsettings timed out after ${root.processMs} ms`
                        : rawErr || `gsettings exited ${r.code}`;
                } else if (r.code !== 0 && !root.gsettingsWarned) {
                    root.gsettingsWarned = true;
                    console.info(`shellf theme: skipping gsettings (${rawErr || "not installed"})`);
                }
                finishOne();
            })) finishOne();
            if (!syncCmd.run(argv, sr => {
                sErr = (sr.code === 0 && !sr.timedOut) ? ""
                    : (sr.timedOut ? `sync-theme timed out after ${root.processMs} ms`
                        : (sr.err || "").trim() || `sync-theme exited ${sr.code}`);
                finishOne();
            }, stdinBundle)) finishOne();
        }
    }
    Command { id: cmd; ms: root.processMs }
    Command { id: syncCmd; ms: root.processMs }
}
