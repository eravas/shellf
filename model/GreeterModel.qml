pragma ComponentBehavior: Bound

import QtQuick
import Quickshell
import Quickshell.Io
import Quickshell.Services.Greetd
import "lib"
import "greeter.mjs" as G

// Greetd auth state machine, user/session discovery, bounded power actions, and read-only
// facade for presentation/skin greeter views. No visual types live here.
Scope {
    id: root
    required property bool testMode
    required property bool dryRun
    required property string initialScheme
    property string backgroundImage: ""
    property string themeCachePath: Quickshell.env("SHELLF_GREETER_THEME_FILE") || "/var/cache/shellf-greeter/theme"

    property string scheme: G.resolveScheme(initialScheme, "")
    property string phase: "idle"        // idle | authenticating | prompt | wrong | error | launching
    property string username: ""
    property var users: []
    property var sessions: []
    property int sessionIndex: 0
    property string prompt: "Password"
    property bool echoResponse: false
    property string message: ""
    property bool messageIsError: false
    property bool capsOn: false
    property string powerConfirm: ""     // "" | "reboot" | "poweroff"

    property var pendingPassword: null
    property bool readyToLaunchFlag: false
    property bool transitionCompleted: false
    property bool launchCommitted: false
    property int transitionCount: 0

    signal clearSecretRequested()
    signal focusSecretRequested()
    signal focusUserRequested()

    readonly property bool available: Greetd.available
    readonly property var currentSession: (sessions.length > 0 && sessionIndex >= 0 && sessionIndex < sessions.length)
        ? sessions[sessionIndex] : null
    readonly property bool canSubmit: phase !== "authenticating" && phase !== "launching"
    readonly property alias facade: greeterFacade

    SystemClock {
        id: sysClock
        precision: SystemClock.Minutes
    }
    readonly property date nowDate: sysClock.date ?? new Date()
    readonly property int hours: nowDate.getHours()
    readonly property int minutes: nowDate.getMinutes()
    readonly property string dateText: isNaN(nowDate.getTime())
        ? "" : nowDate.toLocaleDateString(Qt.locale(), Locale.LongFormat).toUpperCase()

    FileView {
        id: passwdFile
        path: "/etc/passwd"
        blockLoading: true
        printErrors: false
    }

    FileView {
        id: themeFile
        path: root.themeCachePath
        blockLoading: true
        printErrors: false
    }

    Command { id: sessionScan; ms: 3000 }
    Command { id: powerProc; ms: 5000 }

    Timer {
        id: powerConfirmTimer
        interval: 5000
        repeat: false
        onTriggered: root.powerConfirm = ""
    }

    Timer {
        id: launchDeadline
        interval: 800
        repeat: false
        onTriggered: root.onTransitionDone()
    }

    Timer {
        id: authTimeout
        interval: 15000
        repeat: false
        onTriggered: {
            root.pendingPassword = null;
            if (root.phase !== "authenticating") return;
            if (Greetd.available && Greetd.state !== GreetdState.Inactive) Greetd.cancelSession();
            root.phase = "error";
            root.prompt = "Password";
            root.echoResponse = false;
            root.message = "Authentication timed out";
            root.messageIsError = true;
            root.clearSecretRequested();
            root.focusSecretRequested();
        }
    }

    Connections {
        target: Greetd
        function onAuthMessage(message, error, responseRequired, echoResponse) {
            authTimeout.stop();
            const plan = G.planAuthMessage(
                { pendingPassword: root.pendingPassword },
                { message, error, responseRequired, echoResponse }
            );
            if (plan.clearPending) root.pendingPassword = null;
            if (plan.action === "respond") {
                if (plan.message !== "") {
                    root.message = plan.message;
                    root.messageIsError = plan.messageIsError;
                }
                authTimeout.restart();
                Greetd.respond(plan.response);
                return;
            }
            root.phase = "prompt";
            root.prompt = plan.prompt;
            root.echoResponse = plan.echoResponse;
            if (plan.message !== null) {
                root.message = plan.message;
                root.messageIsError = plan.messageIsError;
            }
            root.clearSecretRequested();
            root.focusSecretRequested();
        }
        function onAuthFailure(message) {
            authTimeout.stop();
            root.pendingPassword = null;
            root.readyToLaunchFlag = false;
            root.transitionCompleted = false;
            root.phase = "wrong";
            root.prompt = "Password";
            root.echoResponse = false;
            root.message = message && message !== "" ? message : "Authentication failed";
            root.messageIsError = true;
            root.clearSecretRequested();
            root.focusSecretRequested();
        }
        function onError(err) {
            authTimeout.stop();
            root.pendingPassword = null;
            root.readyToLaunchFlag = false;
            root.transitionCompleted = false;
            root.launchCommitted = false;
            root.phase = "error";
            root.prompt = "Password";
            root.echoResponse = false;
            root.message = err || "greetd error";
            root.messageIsError = true;
            root.clearSecretRequested();
            root.focusSecretRequested();
        }
        function onReadyToLaunch() {
            authTimeout.stop();
            root.pendingPassword = null;
            root.readyToLaunchFlag = true;
            root.transitionCompleted = false;
            root.message = "";
            root.messageIsError = false;
            root.phase = "launching";
            launchDeadline.restart();
        }
        function onLaunched() {
            Qt.quit();
        }
    }

    function submitSecret(secret) {
        if (!root.canSubmit) return;
        const user = root.username.trim();
        if (user === "") {
            root.phase = "error";
            root.message = "Enter a username first";
            root.messageIsError = true;
            root.focusUserRequested();
            return;
        }
        if (!root.currentSession) {
            root.phase = "error";
            root.message = "No Wayland sessions found in /usr/share/wayland-sessions";
            root.messageIsError = true;
            return;
        }
        if (!Greetd.available) {
            root.readyToLaunchFlag = true;
            root.transitionCompleted = false;
            root.message = "";
            root.messageIsError = false;
            root.phase = "launching";
            launchDeadline.restart();
            return;
        }
        if (root.phase === "prompt" && Greetd.state === GreetdState.Authenticating) {
            root.phase = "authenticating";
            authTimeout.restart();
            Greetd.respond(secret);
            return;
        }
        root.pendingPassword = secret;
        root.readyToLaunchFlag = false;
        root.transitionCompleted = false;
        root.launchCommitted = false;
        root.message = "";
        root.messageIsError = false;
        root.phase = "authenticating";
        authTimeout.restart();
        Greetd.createSession(user);
    }

    function cancelPromptSession() {
        authTimeout.stop();
        root.pendingPassword = null;
        if (root.phase === "prompt" && Greetd.available && Greetd.state !== GreetdState.Inactive) {
            Greetd.cancelSession();
            root.phase = "idle";
            root.prompt = "Password";
            root.echoResponse = false;
            root.message = "";
            root.messageIsError = false;
        }
    }

    function onTransitionDone() {
        launchDeadline.stop();
        if (root.phase !== "launching") return;
        root.transitionCompleted = true;
        root.transitionCount++;
        if (!Greetd.available) {
            root.readyToLaunchFlag = false;
            root.phase = "idle";
            root.message = "Preview mode: pre-login transition finished (no GREETD_SOCK)";
            root.messageIsError = false;
            return;
        }
        if (G.canCommitLaunch({
            ready: root.readyToLaunchFlag,
            transitionDone: root.transitionCompleted,
            launched: root.launchCommitted,
            session: root.currentSession
        })) {
            root.launchCommitted = true;
            const cmd = ["systemd-cat", "-t", `shellf-session-${root.currentSession.id}`, "--"]
                .concat(root.currentSession.command);
            Greetd.launch(cmd, root.currentSession.env, true);
            }
    }

    function triggerPower(kind) {
        if (kind === "cancel") {
            root.powerConfirm = "";
            powerConfirmTimer.stop();
            return;
        }
        if (kind !== "suspend" && kind !== "reboot" && kind !== "poweroff") return;
        if (root.phase === "launching" || root.phase === "authenticating") return;
        if (!Greetd.available || root.dryRun) {
            root.message = root.dryRun ? "Dry run: power actions disabled" : "Preview mode: power actions disabled";
            root.messageIsError = false;
            return;
        }
        if (root.powerConfirm !== kind) {
            root.powerConfirm = kind;
            powerConfirmTimer.restart();
            return;
        }
        root.powerConfirm = "";
        powerConfirmTimer.stop();
        powerProc.run(["systemctl", kind], r => {
            if (r.timedOut || r.code !== 0) {
                root.phase = "error";
                root.message = r.timedOut ? `Power action timed out after ${powerProc.ms} ms`
                    : (r.err || `Power action exited with status ${r.code}`);
                root.messageIsError = true;
            }
        });
    }

    function statusObject(skinLoaded, fallbackActive) {
        return {
            available: Greetd.available,
            phase: root.phase,
            skinLoaded,
            fallback: fallbackActive,
            scheme: root.scheme,
            username: root.username,
            users: root.users.map(u => u.user),
            sessions: root.sessions.map(s => s.id),
            sessionIndex: root.sessionIndex,
            transitionCount: root.transitionCount,
            launchCommitted: root.launchCommitted,
            message: root.message,
        };
    }

    Component.onCompleted: {
        root.scheme = G.resolveScheme(root.initialScheme, themeFile.text());
        root.users = G.parsePasswd(passwdFile.text());
        if (root.username === "" && root.users.length > 0) root.username = root.users[0].user;
        const boundary = `SHELLF_FILE_${Date.now()}_${Math.floor(Math.random() * 1e9)}`;
        sessionScan.run([
            "sh", "-c",
            "b=$1; for dir in /usr/share/wayland-sessions /usr/local/share/wayland-sessions; do " +
            "  [ -d \"$dir\" ] || continue; " +
            "  for f in \"$dir\"/*.desktop; do " +
            "    [ -f \"$f\" ] || continue; " +
            "    te=$(sed -n 's/^TryExec=//p' \"$f\" | head -n 1); " +
            "    [ -z \"$te\" ] || command -v \"$te\" >/dev/null 2>&1 || continue; " +
            "    printf '%s:%s:%s\\n' \"$b\" \"$f\" \"$b\"; cat -- \"$f\"; printf '\\n'; " +
            "  done; " +
            "done",
            "sh",
            boundary
        ], r => {
            if (r.timedOut || r.code !== 0) {
                root.message = r.timedOut ? "Wayland session scan timed out" : (r.err || `Session scan exited ${r.code}`);
                root.messageIsError = true;
                return;
            }
            root.sessions = G.parseSessionDump(r.out, boundary);
            if (root.sessionIndex >= root.sessions.length) root.sessionIndex = 0;
            if (root.sessions.length === 0 && root.message === "") {
                root.message = "No Wayland sessions found in /usr/share/wayland-sessions";
                root.messageIsError = true;
            }
        });
    }

    QtObject {
        id: greeterFacade
        readonly property string phase: root.phase
        readonly property bool available: Greetd.available
        readonly property string username: root.username
        readonly property var users: root.users
        readonly property var sessions: root.sessions
        readonly property int sessionIndex: root.sessionIndex
        readonly property string prompt: root.prompt
        readonly property bool echoResponse: root.echoResponse
        readonly property string message: root.message
        readonly property bool messageIsError: root.messageIsError
        readonly property bool canSubmit: root.canSubmit
        readonly property bool capsOn: root.capsOn
        readonly property string scheme: root.scheme
        readonly property int hours: root.hours
        readonly property int minutes: root.minutes
        readonly property string dateText: root.dateText
        readonly property string powerConfirm: root.powerConfirm
        readonly property string backgroundImage: root.backgroundImage

        function setUsername(u) { root.username = String(u ?? ""); }
        function cycleUser() {
            if (!root.canSubmit || root.users.length <= 1) return;
            const cur = root.users.findIndex(u => u.user === root.username);
            root.username = root.users[(cur + 1) % root.users.length].user;
        }
        function cycleSession() {
            if (!root.canSubmit || root.sessions.length <= 1) return;
            root.sessionIndex = (root.sessionIndex + 1) % root.sessions.length;
        }
        function toggleScheme() {
            root.scheme = root.scheme === "dark" ? "light" : "dark";
        }
        function powerAction(kind) { root.triggerPower(kind); }
        function transitionDone() { root.onTransitionDone(); }
        function quitPreview() { if (!Greetd.available || root.testMode) Qt.quit(); }
        function focusSecret() { root.focusSecretRequested(); }
    }
}
