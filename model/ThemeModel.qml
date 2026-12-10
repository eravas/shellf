import QtQuick
import Quickshell
import Quickshell.Io
import "lib"
import "externalThemes.mjs" as ET
import "themeState.mjs" as TS

// Runtime light/dark colour scheme toggle and external theme generator. Restores the
// persisted choice from stateDir/theme.json (else appearance.scheme in config.json),
// regenerates managed external theme configs (qt6ct, rofi, waybar, mango, hypr, hyprlock)
// from the active skin's externalThemePath via themeState.mjs, updates freedesktop/GTK
// color-scheme via gsettings, and syncs via lib/sync-theme.sh.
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

    property var st: null
    property string _scheme: defaultScheme
    readonly property string scheme: _scheme
    property string saveError: ""
    property string syncError: ""
    readonly property string lastError: [saveError, syncError].filter(Boolean).join("; ")
    property var last: null

    property string loadedThemePath: ""
    property var tokensRaw: null
    property string tokensProblem: ""
    property bool pendingRegen: false
    property bool storeBooted: false
    property bool gsettingsWarned: false

    readonly property string syncScript: decodeURIComponent(Qt.resolvedUrl("lib/sync-theme.sh").toString().replace(/^file:\/\//, ""))

    function persistScheme(next) {
        if (dryRun || stateDir === "") return;
        const ext = TS.validScheme(next);
        if (!ext) return;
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

    function ensureState() {
        if (!st) st = TS.initialState(defaultScheme, stateDir !== "", externalThemePath !== "");
    }

    function dispatch(ev) {
        ensureState();
        const res = TS.reduce(st, ev, dryRun);
        st = res.state;
        if (res.state.scheme !== _scheme) _scheme = res.state.scheme;
        if (res.persist !== "") persistScheme(res.persist);
        if (res.submit !== null) submitTheme(res.submit.scheme, res.submit.regen);
        if (res.reloadTokens) {
            loadedThemePath = "";
            tokensFile.reload();
        }
    }

    onEnabledChanged: dispatch({ type: "enabled", value: enabled })

    onExternalThemePathChanged: {
        tokensRaw = null;
        tokensProblem = "";
        dispatch({ type: "externalPathChanged", hasPath: externalThemePath !== "" });
    }

    onDefaultSchemeChanged: dispatch({ type: "defaultSchemeChanged", scheme: defaultScheme })

    readonly property var value: ({ scheme, lastError, last, dryRun })

    function applyScheme(next, actionId) {
        syncError = "";
        last = { action: actionId, scheme: next };
        dispatch({ type: "userApply", scheme: next });
        if (dryRun) console.info(`shellf theme (dry run): ${actionId} → ${next}`);
        return "";
    }

    function resync() {
        syncError = "";
        last = { action: "sync", scheme };
        if (dryRun) {
            console.info(`shellf theme (dry run): sync → ${scheme}`);
            return true;
        }
        dispatch({ type: "resync" });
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
        onLoaded: if (root.storeBooted) root.dispatch({ type: "savedLoaded", savedScheme: ET.parseThemeState(text()) })
        onLoadFailed: (error) => {
            if (error !== FileViewError.FileNotFound)
                console.warn(`shellf theme: cannot read ${path} (FileViewError ${error}); using appearance.scheme`);
            if (root.storeBooted) root.dispatch({ type: "savedLoaded", savedScheme: "" });
        }
        onSaveFailed: (error) => {
            root.saveError = `cannot save theme to ${path} (FileViewError ${error})`;
            console.warn(`shellf theme: ${root.saveError}`);
        }
    }

    Component.onCompleted: {
        ensureState();
        let saved = "";
        if (root.stateDir !== "") {
            const t = themeStore.text();
            if (t !== "") saved = ET.parseThemeState(t);
        }
        storeBooted = true;
        dispatch({ type: "enabled", value: root.enabled });
        dispatch({ type: "boot", savedScheme: saved, hasStateDir: root.stateDir !== "" });
    }

    function finishTokensRead(raw, problem, loadedPath) {
        tokensRaw = raw;
        tokensProblem = problem;
        loadedThemePath = loadedPath;
        dispatch({ type: "tokensFinished" });
    }

    FileView {
        id: tokensFile
        path: root.externalThemePath
        watchChanges: false
        printErrors: false
        onLoaded: {
            let parsed = null;
            let problem = "";
            try {
                parsed = JSON.parse(text());
            } catch (e) {
                problem = "external theme file unreadable";
            }
            root.finishTokensRead(parsed, problem, path);
        }
        onLoadFailed: {
            if (root.externalThemePath === "") return;
            root.finishTokensRead(null, "external theme file unreadable", path);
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
            argv = ["env", `SHELLF_TOKENS_FILE=${root.externalThemePath}`].concat(argv);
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
