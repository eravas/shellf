import QtQuick
import Quickshell
import "lib"

// Runtime light/dark colour scheme toggle. Starts from appearance.scheme in config.json
// (and follows config reloads), and on toggle/set switches the active skin's scheme and
// updates the desktop's freedesktop/GTK color-scheme preference via gsettings (which
// xdg-desktop-portal-gtk exposes to apps that defer to system dark/light mode).
Scope {
    id: root
    required property string defaultScheme
    required property int processMs
    property bool dryRun: false

    property string scheme: defaultScheme === "dark" ? "dark" : "light"
    property string lastError: ""
    property var last: null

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
        gsettingsWriter.submit(next === "dark" ? "prefer-dark" : "prefer-light");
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
        id: gsettingsWriter
        writer: (pref, done) => {
            if (!cmd.run(["gsettings", "set", "org.gnome.desktop.interface", "color-scheme", pref], r => {
                if (r.code === 0 && !r.timedOut) {
                    root.lastError = "";
                } else {
                    const msg = r.timedOut ? `gsettings timed out after ${root.processMs} ms`
                        : (r.err || "").trim() || `gsettings exited ${r.code}`;
                    root.lastError = msg;
                    console.warn(`shellf theme: ${msg}`);
                }
                done();
            })) done();
        }
    }
    Command { id: cmd; ms: root.processMs }
}
