pragma ComponentBehavior: Bound

import QtQuick
import Quickshell
import Quickshell.Io
import Quickshell.Services.Pam
import "lib"
import "faillock.mjs" as F

// The session lock's state machine (Stage 8). The lock itself (WlSessionLock) is in the
// presentation, bound to the contract's wantLocked; it reports the compositor's answer back
// through `secured`. Fail locked: nothing here unlocks except PAM returning Success.
//
// unlocked → locking (lock()) → locked (secured ok) → checking (submit) → unlocked | wrong |
// lockedOut | error. "locking" for longer than 3 s, or losing the lock (secured not ok):
// start the fallback locker (swaylock) through ScopedLaunch, and say so.
//
// - PAM: PamContext with the `login` service (the stack swaylock uses: faillock included).
//   It starts only on submit, answers the prompt at once, and runs to its result: typing,
//   clearing and Esc never touch PAM, so only a wrong password counts as a failed login.
//   abort() (SIGKILL of the PAM process) is never used mid-check.
// - faillock: `faillock --user <me>` (the tally file is the user's, readable) and
//   faillock.conf, read when the lock is taken and after each failure. A lockout disables
//   submit until its end (single-shot timer), then the tally is read again.
// - Marker: $XDG_RUNTIME_DIR/shellf/locked while locked (tmpfs, gone at logout). At start an
//   existing marker re-locks at once: a shellf that restarted while locked takes the lock
//   back (Hyprland: misc:allow_session_lock_restore). promote/rollback refuse while it exists.
//   Its text: "locking" from the request, "locked" once the compositor confirmed the lock
//   (scripts/lock-cmd waits for that, Stage 10e). One writer (LatestWins): writes and the
//   removal land in order, each replaced atomically (write a temp file, rename).
// - Caps lock: on Hyprland `hyprctl devices -j` (main keyboard's capsLock), at lock and on a
//   Caps Lock press; elsewhere the presentation's inference from typed letters.
// Overrides (tests only): SHELLF_RUNTIME_DIR (marker), SHELLF_LOCK_PAM_DIR +
// SHELLF_LOCK_PAM_SERVICE, SHELLF_FAILLOCK_DIR, SHELLF_FAILLOCK_CONF.
Scope {
    id: root
    required property int processMs
    required property string compositorKind   // "hyprland" | …
    required property var fallbackArgv          // lock.fallback, e.g. ["swaylock"]
    property bool allowEmpty: false
    property string skipEnv: ""

    readonly property string runtimeDir: Quickshell.env("SHELLF_RUNTIME_DIR") || (Quickshell.env("XDG_RUNTIME_DIR") ? `${Quickshell.env("XDG_RUNTIME_DIR")}/shellf` : "")
    readonly property string markerPath: runtimeDir ? `${runtimeDir}/locked` : ""
    readonly property string pamDir: Quickshell.env("SHELLF_LOCK_PAM_DIR") || "/etc/pam.d"
    readonly property string pamService: Quickshell.env("SHELLF_LOCK_PAM_SERVICE") || "login"
    readonly property string faillockDir: Quickshell.env("SHELLF_FAILLOCK_DIR") || ""
    readonly property string faillockConf: Quickshell.env("SHELLF_FAILLOCK_CONF") || "/etc/security/faillock.conf"

    property string lockState: "unlocked"
    property var faillock: null
    property string caps: "unknown"
    property string message: ""
    property bool messageIsError: false
    property string prompt: ""
    property string error: ""
    property string lastError: ""
    property bool pamReady: false        // the PAM service file is readable (preflight)
    property string pamProblem: "checking the PAM service"
    property var conf: ({ deny: 3, failInterval: 900, unlockTime: 600 })
    property var pending: null           // the password between submit and PAM's prompt; then null
    // PAM said yes, but the session lock may still be up (a skin's view holding the unlock for
    // its transition, LockScreen): the marker stays until the presentation reports `released`,
    // so a crash during the hold leaves a marker a restart re-locks from. Nothing else ever
    // clears it: if a report were lost, the next start would lock again (the safe direction).
    property bool releasePending: false

    readonly property var value: ({
        state: lockState, faillock, caps, message, messageIsError, prompt, error, lastError, releasePending, allowEmpty,
    })

    // ---- Requests
    // From IPC (hypridle's lock_cmd, via `shellf lock`) and the contract's lock action.
    // → "locking" | "already" | "refused: <why>"
    function lock() {
        if (lockState !== "unlocked") return "already";
        if (!pamReady) {
            lastError = `not locking with shellf: ${pamProblem}`;
            console.warn(`shellf lock: ${lastError}`);
            return `refused: ${pamProblem}`;
        }
        lastError = "";
        error = "";
        message = "";
        prompt = "";
        lockState = "locking";
        // A lock request during a held unlock: the session lock never went away; keep the marker.
        releasePending = false;
        markerWriter.submit("locking");
        lockDeadline.restart();
        return "locking";
    }

    // The contract has already checked id and argument.
    function act(id, arg) {
        if (id === "lock") { const r = lock(); return r.startsWith("refused") ? r : ""; }
        if (id === "secured") return secured(arg.ok);
        if (id === "released") { released("the session lock is released"); return ""; }
        if (id === "caps") { caps = arg.on ? "on" : "off"; return ""; }
        if (id === "capsCheck") { capsTimer.restart(); return ""; }
        if (id === "submit") return submit(arg.password);
        return `unknown lock action ${id}`;
    }

    function secured(ok) {
        if (ok) {
            lockDeadline.stop();
            if (lockState === "locking") { lockState = "locked"; markerWriter.submit("locked"); readFaillock(); readCaps(); }
            return "";
        }
        // Denied, or the compositor ended our lock: never just carry on unlocked. Hand the
        // session to the fallback locker and say so.
        fallback(lockState === "locking" ? "the compositor did not grant the lock" : "the lock was lost");
        return "";
    }

    function fallback(why) {
        lockDeadline.stop();
        lastError = `${why}; started ${root.fallbackArgv.join(" ")} instead`;
        console.warn(`shellf lock: ${lastError}`);
        pending = null;
        lockState = "unlocked";
        clearMarker();
        starter.start("lock-fallback", root.fallbackArgv, "", e => {
            if (e) { root.lastError = `${why}; the fallback ${root.fallbackArgv[0]} failed too: ${e}`; console.warn(`shellf lock: ${root.lastError}`); }
        });
    }

    function submit(password) {
        if (!["locked", "wrong", "error"].includes(lockState)) return "not waiting for a password";
        if (pam.active && !pam.responseRequired) return "PAM is still running";
        if (pam.active) {
            if (password === "") return "enter your password";
            lockState = "checking";
            pam.respond(password);
            return "";
        }
        message = "";
        messageIsError = false;
        prompt = "";
        error = "";
        lockState = "checking";
        // An empty password on a fresh stack (pam_fprintd/pam_u2f) starts PAM without pre-seeding
        // `pending`, so any fallback password prompt asks the user instead of auto-submitting "".
        pending = password === "" && allowEmpty ? null : password;
        if (!pam.start()) {
            pending = null;
            lockState = "error";
            error = `PAM did not start (service ${pamService} in ${pamDir})`;
        }
        return "";
    }

    function unlocked() {
        pending = null;
        faillock = null;
        message = "";
        prompt = "";
        // Before the state changes: the presentation reports `released` as soon as wantLocked
        // turns false (an unheld unlock: in the same binding pass), and the action is enabled
        // only while releasePending is true. Set after, the report was refused.
        releasePending = true;
        lockState = "unlocked";
    }
    function released(why) {
        if (!releasePending) return;
        releasePending = false;
        if (lockState === "unlocked") clearMarker();
        else console.info(`shellf lock: ${why}, but locked again meanwhile; marker kept`);
    }
    function clearMarker() {
        markerWriter.submit("");
    }

    PamContext {
        id: pam
        config: root.pamService
        configDirectory: root.pamDir
        onPamMessage: {
            if (responseRequired) {
                if (root.pending !== null && !responseVisible) {
                    const p = root.pending;
                    root.pending = null;
                    respond(p);
                } else {
                    // A second prompt (not in the login stack; another PAM setup could ask).
                    root.pending = null;
                    root.prompt = message;
                    root.lockState = "locked";
                }
            } else if (message) {
                // faillock sends two lines ("The account is locked …", "(1 minute left …)"):
                // keep every line of this conversation (cleared on the next submit).
                root.message = root.message ? `${root.message}\n${message}` : message;
                root.messageIsError = root.messageIsError || messageIsError;
            }
        }
        onCompleted: (result) => {
            root.pending = null;
            if (root.lockState === "unlocked") return;
            if (result === PamResult.Success) { root.unlocked(); return; }
            root.lockState = "wrong";
            root.readFaillock();
        }
        onError: (err) => {
            root.pending = null;
            if (root.lockState === "unlocked") return;
            root.lockState = "error";
            root.error = err === PamError.StartFailed ? `PAM could not start (service ${root.pamService})`
                : err === PamError.TryAuthFailed ? "PAM authentication could not run" : "PAM internal error";
            console.warn(`shellf lock: ${root.error}`);
            root.readFaillock();   // a module may still have counted a failure
        }
    }

    // ---- faillock
    function readFaillock() {
        const args = ["faillock", "--user", Quickshell.env("USER") || Quickshell.env("LOGNAME") || ""].concat(faillockDir ? ["--dir", faillockDir] : []);
        failCmd.run(args, r => {
            if (root.lockState === "unlocked") return;
            if (r.code !== 0 || r.timedOut) { root.faillock = null; return; }   // unknown: no count shown
            const s = F.state(F.parseTally(r.out), root.conf, Date.now());
            root.faillock = Object.assign({ deny: root.conf.deny, unlockTime: root.conf.unlockTime }, s);
            if (s.lockedUntil && ["wrong", "locked", "error"].includes(root.lockState)) {
                root.lockState = "lockedOut";
                if (s.lockedUntil !== Infinity) {
                    lockoutEnd.interval = Math.min(2147483647, Math.max(1000, s.lockedUntil - Date.now() + 500));
                    lockoutEnd.restart();
                }
            }
        });
    }
    FileView {
        path: root.faillockConf
        printErrors: false
        onLoaded: root.conf = F.parseConf(text())
    }
    Timer {
        id: lockoutEnd
        onTriggered: {
            if (root.lockState !== "lockedOut") return;
            root.lockState = "locked";
            root.readFaillock();
        }
    }

    // ---- Caps lock (Hyprland reports it; elsewhere the presentation infers it)
    function readCaps() {
        if (compositorKind !== "hyprland") return;
        capsCmd.run(["hyprctl", "devices", "-j"], r => {
            try {
                const kb = (JSON.parse(r.out).keyboards ?? []).find(k => k.main) ?? null;
                if (kb) root.caps = kb.capsLock ? "on" : "off";
            } catch (e) { /* unknown stays */ }
        });
    }
    Timer {
        id: capsTimer
        interval: 150   // after the compositor has applied the key
        onTriggered: root.readCaps()
    }

    // ---- Preflight: the PAM service file must be readable, or shellf never locks (the
    // lock_cmd then runs swaylock).
    FileView {
        path: `${root.pamDir}/${root.pamService}`
        printErrors: false
        onLoaded: { root.pamReady = true; root.pamProblem = ""; root.pamChecked = true; root.tryRelock(); }
        onLoadFailed: {
            root.pamReady = false;
            root.pamProblem = `PAM service ${root.pamService} not readable in ${root.pamDir}`;
            root.pamChecked = true;
            root.tryRelock();
        }
    }

    // ---- Restart while locked: the marker says so; lock again at once.
    FileView {
        id: marker
        path: root.markerPath
        printErrors: false
        onLoaded: {
            if (root.lockState !== "unlocked") return;
            console.warn("shellf lock: started while the session was locked (marker); locking again");
            root.relockWhenReady = true;
            root.tryRelock();
        }
    }
    property bool relockWhenReady: false
    property bool pamChecked: false
    // Both the marker and the PAM preflight must be known, in either order. Without PAM the
    // session must still not stay on the compositor's lockdead screen: the fallback locker
    // takes the lock over instead.
    function tryRelock() {
        if (!relockWhenReady || !pamChecked) return;
        relockWhenReady = false;
        if (pamReady) lock();
        else fallback(`restarted while locked, but ${pamProblem}`);
    }

    Timer {
        id: lockDeadline
        interval: 3000
        onTriggered: if (root.lockState === "locking") root.fallback("the compositor did not confirm the lock within 3 s")
    }

    // The marker's one writer: "locking", "locked", or "" (remove). The newest wins; one at a time.
    LatestWins {
        id: markerWriter
        writer: (text, done) => {
            if (!root.runtimeDir || !root.markerPath) {
                console.warn("shellf lock: XDG_RUNTIME_DIR unset; refusing insecure /tmp marker fallback");
                done();
                return;
            }
            const argv = text === "" ? ["rm", "-f", "--", root.markerPath]
                : ["sh", "-c", 'mkdir -m 700 -p -- "$1" && [ ! -L "$1" ] && [ -O "$1" ] && tmp=$(mktemp "$1/.locked.XXXXXX") && { printf "%s\\n" "$3" > "$tmp" && mv -f -- "$tmp" "$2" || { rm -f -- "$tmp"; exit 1; }; }', "sh", root.runtimeDir, root.markerPath, text];
            markerCmd.run(argv, r => {
                if (r.code !== 0 || r.timedOut) console.warn(`shellf lock: cannot ${text === "" ? "remove" : "write"} ${root.markerPath}: ${r.err || "timed out"}`);
                done();
            });
        }
    }
    Command { id: markerCmd; ms: root.processMs }
    Command { id: failCmd; ms: root.processMs }
    Command { id: capsCmd; ms: root.processMs }
    ScopedLaunch { id: starter; ms: root.processMs; skipEnv: root.skipEnv }
}
