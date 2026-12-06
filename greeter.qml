pragma ComponentBehavior: Bound

import QtQuick
import Quickshell
import Quickshell.Io
import Quickshell.Services.Greetd
import "presentation/common"
import "model/lib"
import "model/greeter.mjs" as G

// Standalone greetd + cage greeter entry point (Phase 5). Installed to /usr/share/shellf/
// greeter.qml so the unprivileged `greeter` user can launch it via:
//   cage -s -- qs -p /usr/share/shellf/greeter.qml
// Hosts session/user discovery, SecretField, and Quickshell.Services.Greetd, delegates visual
// rendering to skins/brut/Greeter.qml (over the contract-free GreeterScene), falls back to a
// built-in QtQuick view if the skin is unavailable, and waits for pre-login transitions
// to finish before calling Greetd.launch().
ShellRoot {
    id: root

    readonly property bool testMode: Quickshell.env("SHELLF_GREETER_TEST") === "1"
    readonly property bool dryRun: Quickshell.env("SHELLF_DRY_RUN") === "1"
    readonly property string forcedSkin: Quickshell.env("SHELLF_GREETER_SKIN") || ""
    readonly property bool forceFallback: forcedSkin === "fallback" || forcedSkin === "none"
    readonly property string backgroundImage: Quickshell.env("SHELLF_GREETER_BG") || ""

    property string scheme: Quickshell.env("SHELLF_GREETER_SCHEME") === "dark" ? "dark" : "light"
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

    readonly property var currentSession: (sessions.length > 0 && sessionIndex >= 0 && sessionIndex < sessions.length)
        ? sessions[sessionIndex] : null
    readonly property bool canSubmit: phase !== "authenticating" && phase !== "launching"
    readonly property bool skinLoaded: skinLoader.status === Loader.Ready && skinLoader.item !== null
    readonly property bool fallbackActive: fallbackLoader.status === Loader.Ready && fallbackLoader.item !== null

    // ---- minute clock (zero wakeups between minutes)
    SystemClock {
        id: sysClock
        precision: SystemClock.Minutes
    }
    readonly property date nowDate: sysClock.date ?? new Date()
    readonly property int hours: nowDate.getHours()
    readonly property int minutes: nowDate.getMinutes()
    readonly property string dateText: isNaN(nowDate.getTime())
        ? "" : nowDate.toLocaleDateString(Qt.locale(), Locale.LongFormat).toUpperCase()

    // ---- user discovery (/etc/passwd)
    FileView {
        id: passwdFile
        path: "/etc/passwd"
        blockLoading: true
        printErrors: false
    }

    // ---- Wayland session discovery (/usr/share/wayland-sessions/*.desktop, bounded)
    Command {
        id: sessionScan
        ms: 3000
    }

    // ---- power action runner (real greetd only; two-click confirmed, bounded)
    Command {
        id: powerProc
        ms: 5000
    }
    Timer {
        id: powerConfirmTimer
        interval: 5000
        repeat: false
        onTriggered: root.powerConfirm = ""
    }

    // ---- pre-login launch deadline (ensures slow/broken animations cannot wedge login)
    Timer {
        id: launchDeadline
        interval: 800
        repeat: false
        onTriggered: root.onTransitionDone()
    }

    // ---- Greetd protocol handling
    Connections {
        target: Greetd
        function onAuthMessage(message, error, responseRequired, echoResponse) {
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
            secretField.text = "";
            secretField.forceActiveFocus();
        }
        function onAuthFailure(message) {
            root.pendingPassword = null;
            root.readyToLaunchFlag = false;
            root.transitionCompleted = false;
            root.phase = "wrong";
            root.prompt = "Password";
            root.echoResponse = false;
            root.message = message && message !== "" ? message : "Authentication failed";
            root.messageIsError = true;
            secretField.text = "";
            secretField.forceActiveFocus();
        }
        function onError(err) {
            root.pendingPassword = null;
            root.readyToLaunchFlag = false;
            root.transitionCompleted = false;
            root.launchCommitted = false;
            root.phase = "error";
            root.prompt = "Password";
            root.echoResponse = false;
            root.message = err || "greetd error";
            root.messageIsError = true;
            secretField.text = "";
            secretField.forceActiveFocus();
        }
        function onReadyToLaunch() {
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
            if (win.activeView && typeof win.activeView.focusUser === "function") win.activeView.focusUser();
            return;
        }
        if (!root.currentSession) {
            root.phase = "error";
            root.message = "No Wayland sessions found in /usr/share/wayland-sessions";
            root.messageIsError = true;
            return;
        }
        if (!Greetd.available) {
            // Preview mode (tty check without GREETD_SOCK): play pre-login transition only.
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
        Greetd.createSession(user);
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
            Greetd.launch(root.currentSession.command, root.currentSession.env, true);
        }
    }

    function triggerPower(kind) {
        if (kind !== "reboot" && kind !== "poweroff") return;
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

    Component.onCompleted: {
        root.users = G.parsePasswd(passwdFile.text());
        if (root.username === "" && root.users.length > 0) root.username = root.users[0].user;
        sessionScan.run([
            "sh", "-c",
            "for dir in /usr/share/wayland-sessions /usr/local/share/wayland-sessions; do " +
            "  [ -d \"$dir\" ] || continue; " +
            "  for f in \"$dir\"/*.desktop; do " +
            "    [ -f \"$f\" ] || continue; " +
            "    te=$(sed -n 's/^TryExec=//p' \"$f\" | head -n 1); " +
            "    [ -z \"$te\" ] || command -v \"$te\" >/dev/null 2>&1 || continue; " +
            "    printf '===FILE:%s===\\n' \"$f\"; cat -- \"$f\"; printf '\\n'; " +
            "  done; " +
            "done"
        ], r => {
            if (r.timedOut || r.code !== 0) {
                root.message = r.timedOut ? "Wayland session scan timed out" : (r.err || `Session scan exited ${r.code}`);
                root.messageIsError = true;
                return;
            }
            root.sessions = G.parseSessionDump(r.out);
            if (root.sessionIndex >= root.sessions.length) root.sessionIndex = 0;
            if (root.sessions.length === 0 && root.message === "") {
                root.message = "No Wayland sessions found in /usr/share/wayland-sessions";
                root.messageIsError = true;
            }
        });
    }

    // ---- facade exposed to skin / fallback view (no raw Greetd handle)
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
        function focusSecret() { secretField.forceActiveFocus(); }
    }

    FloatingWindow {
        id: win
        visible: true
        fullscreen: true
        implicitWidth: 1280
        implicitHeight: 720
        title: "shellf greeter"
        color: "#100F0E"

        readonly property var activeView: root.skinLoaded ? skinLoader.item : fallbackLoader.item

        Item {
            id: host
            anchors.fill: parent

            Shortcut {
                sequence: "Ctrl+Q"
                enabled: !Greetd.available || root.testMode
                onActivated: Qt.quit()
            }

            QtObject {
                id: fieldUi
                readonly property bool empty: secretField.empty
                readonly property bool fieldFocused: secretField.activeFocus
            }

            function skinFileUrl(relPath) {
                const raw = `${Quickshell.shellDir}/${relPath}`;
                return `file://${raw.replace(/%/g, "%25").replace(/#/g, "%23").replace(/\?/g, "%3F")}`;
            }

            Loader {
                id: brutData
                active: !root.forceFallback
                function reloadData() {
                    if (!active) { setSource(""); return; }
                    setSource(host.skinFileUrl("skins/brut/Brut.qml"), { scheme: root.scheme });
                }
                Component.onCompleted: reloadData()
                onActiveChanged: reloadData()
                Binding { target: brutData.item; property: "scheme"; value: root.scheme; when: brutData.status === Loader.Ready }
                onStatusChanged: if (status === Loader.Error) console.warn("shellf greeter: brut data failed to load; using fallback")
            }

            Loader {
                id: skinLoader
                anchors.fill: parent
                readonly property bool wantActive: !root.forceFallback && brutData.status === Loader.Ready && brutData.item !== null && brutData.item.ok
                property bool loadedOnce: false
                function syncSkin() {
                    if (!wantActive) { loadedOnce = false; setSource(""); return; }
                    if (loadedOnce) return;
                    loadedOnce = true;
                    setSource(host.skinFileUrl("skins/brut/Greeter.qml"), { greeter: greeterFacade, ui: fieldUi });
                }
                onWantActiveChanged: syncSkin()
                Component.onCompleted: syncSkin()
                onStatusChanged: if (status === Loader.Error) console.warn("shellf greeter: brut Greeter.qml failed to load; using fallback")
            }

            Loader {
                id: fallbackLoader
                anchors.fill: parent
                active: !root.skinLoaded
                sourceComponent: fallbackView
            }

            Component {
                id: fallbackView
                Rectangle {
                    id: fb
                    color: "#100F0E"
                    readonly property Item secretSlot: fbFieldSlot
                    readonly property var secretStyle: ({ color: "#F3F3F0", padX: 10 })
                    function focusUser() { fbUser.forceActiveFocus(); }
                    function two(n) { return String(n).padStart(2, "0"); }

                    readonly property string phase: greeterFacade.phase
                    onPhaseChanged: if (phase === "launching") Qt.callLater(() => greeterFacade.transitionDone())

                    Rectangle {
                        anchors.centerIn: parent
                        width: 400
                        height: fbCol.implicitHeight + 36
                        color: "#1E1B19"
                        border.width: 2
                        border.color: greeterFacade.phase === "wrong" ? "#FF5A1F" : greeterFacade.phase === "error" ? "#FF1E7A" : "#3E3934"

                        Column {
                            id: fbCol
                            x: 18; y: 18; width: parent.width - 36
                            spacing: 10

                            Text {
                                color: "#FF5A1F"
                                font.pixelSize: 11; font.bold: true
                                text: `SHELLF GREETER · FALLBACK · ${fb.two(greeterFacade.hours)}:${fb.two(greeterFacade.minutes)}`
                            }
                            Rectangle {
                                width: parent.width; height: 28
                                color: "#161412"; border.width: 1; border.color: "#3E3934"
                                Text {
                                    anchors { left: parent.left; leftMargin: 10; verticalCenter: parent.verticalCenter }
                                    color: "#F3F3F0"; font.pixelSize: 12
                                    text: root.currentSession ? `SESSION: ${root.currentSession.name}` : "NO SESSION"
                                }
                                MouseArea {
                                    anchors.fill: parent
                                    enabled: greeterFacade.canSubmit
                                    onClicked: greeterFacade.cycleSession()
                                }
                            }
                            Rectangle {
                                width: parent.width; height: 34
                                color: "#161412"; border.width: 1; border.color: fbUser.activeFocus ? "#FF5A1F" : "#3E3934"
                                TextInput {
                                    id: fbUser
                                    anchors { fill: parent; leftMargin: 10; rightMargin: 10 }
                                    verticalAlignment: TextInput.AlignVCenter
                                    clip: true; readOnly: !greeterFacade.canSubmit
                                    color: "#F3F3F0"; font.pixelSize: 12
                                    Component.onCompleted: text = greeterFacade.username
                                    Connections {
                                        target: greeterFacade
                                        function onUsernameChanged() { if (fbUser.text !== greeterFacade.username) fbUser.text = greeterFacade.username; }
                                    }
                                    onTextEdited: greeterFacade.setUsername(text)
                                    Keys.onPressed: (e) => {
                                        if (e.key === Qt.Key_Return || e.key === Qt.Key_Enter || e.key === Qt.Key_Tab || e.key === Qt.Key_Backtab) {
                                            greeterFacade.focusSecret(); e.accepted = true;
                                        }
                                    }
                                }
                            }
                            Rectangle {
                                width: parent.width; height: 34
                                color: "#161412"; border.width: 1; border.color: fieldUi.fieldFocused ? "#FF5A1F" : "#3E3934"
                                Item { id: fbFieldSlot; anchors.fill: parent }
                                Text {
                                    visible: fieldUi.empty
                                    anchors { left: parent.left; leftMargin: 10; verticalCenter: parent.verticalCenter }
                                    color: "#9E9890"; font.pixelSize: 11
                                    text: greeterFacade.prompt.toUpperCase()
                                }
                            }
                            Text {
                                visible: greeterFacade.message !== ""
                                width: parent.width; wrapMode: Text.Wrap
                                color: greeterFacade.messageIsError ? "#FF1E7A" : "#A39D95"
                                font.pixelSize: 11
                                text: greeterFacade.message
                            }
                            Row {
                                spacing: 8
                                Rectangle {
                                    width: 72; height: 24; color: "#161412"; border.width: 1; border.color: "#3E3934"
                                    Text { anchors.centerIn: parent; color: "#A39D95"; font.pixelSize: 10; text: greeterFacade.powerConfirm === "reboot" ? "CONFIRM?" : "REBOOT" }
                                    MouseArea { anchors.fill: parent; onClicked: greeterFacade.powerAction("reboot") }
                                }
                                Rectangle {
                                    width: 82; height: 24; color: "#161412"; border.width: 1; border.color: "#3E3934"
                                    Text { anchors.centerIn: parent; color: "#A39D95"; font.pixelSize: 10; text: greeterFacade.powerConfirm === "poweroff" ? "CONFIRM?" : "POWEROFF" }
                                    MouseArea { anchors.fill: parent; onClicked: greeterFacade.powerAction("poweroff") }
                                }
                                Rectangle {
                                    visible: !greeterFacade.available
                                    width: 56; height: 24; color: "#161412"; border.width: 1; border.color: "#3E3934"
                                    Text { anchors.centerIn: parent; color: "#F3F3F0"; font.pixelSize: 10; text: "QUIT" }
                                    MouseArea { anchors.fill: parent; onClicked: greeterFacade.quitPreview() }
                                }
                            }
                        }
                    }
                }
            }

            SecretField {
                id: secretField
                slot: win.activeView ? (win.activeView.secretSlot ?? null) : null
                style: win.activeView ? (win.activeView.secretStyle ?? ({})) : ({})
                secret: !root.echoResponse
                clearOnEsc: false
                readOnly: !root.canSubmit
                onSubmitted: {
                    if (!root.canSubmit) return;
                    root.submitSecret(secretField.take());
                }
                onEscaped: {
                    if (!secretField.empty) {
                        secretField.text = "";
                        return;
                    }
                    if (root.phase === "prompt" && Greetd.available && Greetd.state !== GreetdState.Inactive) {
                        Greetd.cancelSession();
                        root.phase = "idle";
                        root.prompt = "Password";
                        root.echoResponse = false;
                        root.message = "";
                        root.messageIsError = false;
                    }
                }
                onTabbed: {
                    if (win.activeView && typeof win.activeView.focusUser === "function") win.activeView.focusUser();
                }
                onCapsSeen: (on) => { root.capsOn = on; }
                Component.onCompleted: Qt.callLater(() => secretField.forceActiveFocus())
            }
        }
    }

    // ---- IPC status & test hooks (submitTest/quit refused outside preview or test mode)
    IpcHandler {
        target: "greeter"
        function status(): string {
            return JSON.stringify({
                available: Greetd.available,
                phase: root.phase,
                skinLoaded: root.skinLoaded,
                fallback: root.fallbackActive,
                scheme: root.scheme,
                username: root.username,
                users: root.users.map(u => u.user),
                sessions: root.sessions.map(s => s.id),
                sessionIndex: root.sessionIndex,
                transitionCount: root.transitionCount,
                launchCommitted: root.launchCommitted,
                message: root.message,
            });
        }
        function setScheme(s: string): string {
            if (Greetd.available && !root.testMode) return "refused";
            if (s !== "light" && s !== "dark") return "invalid";
            root.scheme = s;
            return "ok";
        }
        function submitTest(user: string, password: string): string {
            if (!root.testMode) return "refused";
            root.username = user;
            root.submitSecret(password);
            return "ok";
        }
        function quit(): string {
            if (Greetd.available && !root.testMode) return "refused";
            Qt.callLater(Qt.quit);
            return "ok";
        }
    }
}
