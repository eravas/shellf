import QtQuick
import Quickshell

// The one way the shell starts programs: each in its own transient scope under app.slice
// (scoped-launch.sh), so it survives a restart of shellf.service, whose cgroup a plain
// detached launch would share. start(name, argv, workdir, cb) → "" if started, else the
// reason; cb(error) is called once the outcome is known ("" = running or handed off).
// Bounded: the script waits at most 2 s for the scope, Command kills it at `ms`. A failure
// (systemd-run missing or refused, program not found) is reported, never worked around.
Scope {
    id: root
    property int ms: 3000
    property string skipEnv: ""
    readonly property bool busy: cmd.busy
    readonly property string script: decodeURIComponent(Qt.resolvedUrl("scoped-launch.sh").toString().replace(/^file:\/\//, ""))

    // systemd unit names: letters, digits and ":_.\-" only.
    function unitFor(name) {
        const clean = String(name).replace(/[^A-Za-z0-9_.-]/g, "_").slice(0, 60) || "app";
        return `app-shellf-${clean}-${Math.floor(Math.random() * 0xffffffff).toString(16)}`;
    }

    function start(name, argv, workdir, cb) {
        if (!argv || argv.length === 0) return "nothing to launch";
        if (cmd.busy) return "still starting the previous program";
        const prefix = skipEnv !== "" ? ["env", `SHELLF_SCOPED_ENV_SKIP=${skipEnv}`, "sh"] : ["sh"];
        cmd.run(prefix.concat([script, unitFor(name), workdir || "-"], argv), r => {
            const error = r.timedOut ? `${name}: did not start within ${cmd.ms} ms`
                : r.code === 0 ? "" : (r.err || `${name}: exit ${r.code}`);
            if (error) console.warn(`shellf launch: ${error}`);
            if (cb) cb(error);
        });
        return "";
    }

    Command {
        id: cmd
        ms: root.ms
    }
}
