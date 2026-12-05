import QtQuick
import Quickshell
import "lib"

// Runtime light/dark colour scheme toggle. Starts from appearance.scheme in config.json
// (and follows config reloads), and on toggle/set switches the active skin's scheme,
// updates freedesktop/GTK color-scheme via gsettings, and syncs qt6ct, swaylock, and
// swaync configs via lib/sync-theme.sh. Already-open Qt6 apps (e.g. pcmanfm-qt) may need
// reopening to pick up palette changes.
Scope {
    id: root
    required property string defaultScheme
    required property int processMs
    property bool dryRun: false

    property string scheme: defaultScheme === "dark" ? "dark" : "light"
    property string lastError: ""
    property var last: null

    readonly property string syncScript: Qt.resolvedUrl("lib/sync-theme.sh").toString().replace(/^file:\/\//, "")

    onDefaultSchemeChanged: scheme = defaultScheme === "dark" ? "dark" : "light"

    readonly property var value: ({ scheme, lastError, last, dryRun })

    function applyScheme(next, actionId) {
        scheme = next;
        lastError = "";
        last = { action: actionId, scheme: next };
        if (dryRun) {
            console.info(`shellf theme (dry run): ${actionId} → ${next}`);
            return "";
        }
        themeWriter.submit(next);
        return "";
    }

    function act(id, arg) {
        if (id === "toggle") return applyScheme(scheme === "dark" ? "light" : "dark", id);
        if (id === "set" && arg && (arg.scheme === "light" || arg.scheme === "dark")) {
            return applyScheme(arg.scheme, id);
        }
        return `unknown theme action ${id}`;
    }

    LatestWins {
        id: themeWriter
        writer: (next, done) => {
            const pref = next === "dark" ? "prefer-dark" : "prefer-light";
            const runSync = (gErr) => {
                if (!syncCmd.run(["sh", root.syncScript, next], sr => {
                    const sErr = (sr.code === 0 && !sr.timedOut) ? ""
                        : (sr.timedOut ? `sync-theme timed out after ${root.processMs} ms`
                            : (sr.err || "").trim() || `sync-theme exited ${sr.code}`);
                    const combined = [gErr, sErr].filter(Boolean).join("; ");
                    root.lastError = combined;
                    if (combined) console.warn(`shellf theme: ${combined}`);
                    done();
                })) {
                    root.lastError = gErr;
                    if (gErr) console.warn(`shellf theme: ${gErr}`);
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
