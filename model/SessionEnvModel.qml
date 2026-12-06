import QtQuick
import Quickshell
import "lib"
import "sessionenv.mjs" as SE

// The session variables apps need (Stage 10e; sessionenv.mjs). shellf's own environment is
// fixed at start; on Hyprland the compositor's import can land after shellf.service started.
// When a REQUIRED one is missing here, the user manager's environment is read (busctl,
// bounded) at start and then up to `tries` more times, `retryMs` apart (one single-shot
// timer, re-armed only while something is still missing: nothing runs once settled).
// Launches take the manager's values themselves (lib/scoped-launch.sh).
//   value: { notices: [{ key, message }], recovered: [names], checked: bool }
Scope {
    id: root
    required property int processMs
    property int tries: 5
    property int retryMs: 2000

    readonly property var missingHere: SE.missingHere(n => Quickshell.env(n))
    property var manager: null          // the manager's environment once read, else null
    property int attempts: 0
    property var said: []                 // recovered names already logged
    readonly property var result: SE.status(missingHere, manager)
    readonly property string skipEnv: manager !== null && attempts > tries
        ? missingHere.filter(k => !Object.prototype.hasOwnProperty.call(manager, k)).join(" ")
        : ""
    readonly property string currentDesktop: Quickshell.env("XDG_CURRENT_DESKTOP") || (manager && manager.XDG_CURRENT_DESKTOP) || ""
    readonly property var value: ({ notices: result.notices, recovered: result.recovered, checked: missingHere.length === 0 || attempts > 0 })

    function read() {
        attempts++;
        cmd.run(["busctl", "--user", `--timeout=${Math.max(1, Math.floor(root.processMs / 1000))}`, "get-property",
                 "org.freedesktop.systemd1", "/org/freedesktop/systemd1", "org.freedesktop.systemd1.Manager", "Environment"], r => {
            if (r.code === 0 && !r.timedOut) root.manager = SE.parseManagerEnv(r.out);
            const still = SE.status(root.missingHere, root.manager);
            for (const n of still.recovered) {
                if (root.said.includes(n)) continue;
                root.said = root.said.concat([n]);
                console.info(`shellf session: ${n} arrived in the user manager after shellf started; launches take it from there`);
            }
            if (still.notices.length > 0 && root.attempts <= root.tries) retry.restart();
            else for (const n of still.notices) console.warn(`shellf session: ${n.message}`);   // once, at the end
        });
    }

    Command { id: cmd; ms: root.processMs }
    Timer { id: retry; interval: root.retryMs; repeat: false; onTriggered: root.read() }
    Component.onCompleted: {
        if (missingHere.length === 0) return;
        console.info(`shellf session: missing from shellf's environment at start: ${missingHere.join(", ")}; reading the user manager's`);
        read();
    }
}
