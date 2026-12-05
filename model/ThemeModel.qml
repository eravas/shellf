import QtQuick
import Quickshell
import Quickshell.Io
import "lib"
import "externalThemes.mjs" as ET

// Runtime light/dark colour scheme toggle and external theme generator. Starts from
// appearance.scheme in config.json (and follows config reloads), regenerates managed
// external theme configs (qt6ct, swaylock, swaync, fuzzel) from skins/brut/tokens.json
// on startup/reload/resync, updates freedesktop/GTK color-scheme via gsettings, and syncs
// the active scheme via lib/sync-theme.sh. Already-open Qt6 apps (e.g. pcmanfm-qt) may
// need reopening to pick up palette changes.
Scope {
    id: root
    required property string defaultScheme
    required property int processMs
    property bool enabled: false
    property bool dryRun: false

    property string scheme: defaultScheme === "dark" ? "dark" : "light"
    property string lastError: ""
    property var last: null

    property bool tokensReady: false
    property var tokensRaw: null
    property string tokensProblem: ""
    property bool startupSynced: false
    property bool pendingResync: false

    readonly property string syncScript: Qt.resolvedUrl("lib/sync-theme.sh").toString().replace(/^file:\/\//, "")

    function maybeStartupSync() {
        if (!enabled || !tokensReady || startupSynced) return;
        startupSynced = true;
        scheme = defaultScheme === "dark" ? "dark" : "light";
        if (!dryRun) themeWriter.submit({ scheme, regen: true });
    }

    onEnabledChanged: maybeStartupSync()

    onDefaultSchemeChanged: {
        const next = defaultScheme === "dark" ? "dark" : "light";
        scheme = next;
        if (enabled && startupSynced && !dryRun) themeWriter.submit({ scheme: next, regen: true });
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
        id: tokensFile
        path: Qt.resolvedUrl("../skins/brut/tokens.json").toString().replace(/^file:\/\//, "")
        watchChanges: false
        printErrors: false
        onLoaded: {
            try {
                root.tokensRaw = JSON.parse(text());
                root.tokensProblem = "";
            } catch (e) {
                root.tokensRaw = null;
                root.tokensProblem = "tokens.json unreadable";
            }
            root.tokensReady = true;
            if (root.pendingResync) {
                root.pendingResync = false;
                if (!root.dryRun) themeWriter.submit({ scheme: root.scheme, regen: true });
            } else {
                root.maybeStartupSync();
            }
        }
        onLoadFailed: {
            root.tokensRaw = null;
            root.tokensProblem = "tokens.json unreadable";
            root.tokensReady = true;
            if (root.pendingResync) {
                root.pendingResync = false;
                if (!root.dryRun) themeWriter.submit({ scheme: root.scheme, regen: true });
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
