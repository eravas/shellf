pragma ComponentBehavior: Bound

import QtQuick
import Quickshell
import Quickshell.Io
import "model"
import "presentation"
import "presentation/common"
import "presentation/ui"

// Standalone greetd + cage greeter composition root. Installed to /usr/share/shellf/greeter.qml
// so the unprivileged `greeter` user can launch it via:
//   cage -s -- qs -p /usr/share/shellf/greeter.qml
// Wires GreeterModel (auth, discovery, facade) to presentation/ui/Greeter.qml (or GreeterFallback.qml).
ShellRoot {
    id: root

    readonly property bool testMode: !gm.available && Quickshell.env("SHELLF_GREETER_TEST") === "1"
    readonly property bool forceFallback: Quickshell.env("SHELLF_GREETER_FALLBACK") === "1" || Quickshell.env("SHELLF_GREETER_SKIN") === "fallback"
    readonly property bool uiLoaded: greeterLoader.status === Loader.Ready && greeterLoader.item !== null
    readonly property bool fallbackActive: fallbackLoader.status === Loader.Ready && fallbackLoader.item !== null

    GreeterModel {
        id: gm
        testMode: root.testMode
        dryRun: Quickshell.env("SHELLF_DRY_RUN") === "1"
        initialScheme: Quickshell.env("SHELLF_GREETER_SCHEME") || ""
        backgroundImage: Quickshell.env("SHELLF_GREETER_BG") || "/var/cache/shellf-greeter/wallpaper.png"
        onClearSecretRequested: secretField.text = ""
        onFocusSecretRequested: secretField.forceActiveFocus()
        onFocusUserRequested: if (win.activeView && typeof win.activeView.focusUser === "function") win.activeView.focusUser()
    }

    TokenLoader {
        id: tokenLoader
        scheme: gm.scheme
        generatedPath: `${Quickshell.env("SHELLF_GREETER_DIR") || "/var/cache/shellf-greeter"}/tokens.json`
    }

    FloatingWindow {
        id: win
        visible: true
        fullscreen: true
        implicitWidth: 1280
        implicitHeight: 720
        title: "shellf greeter"
        color: Tokens.ok ? Tokens.t.color.ground : "transparent"

        readonly property var activeView: root.uiLoaded ? greeterLoader.item : fallbackLoader.item

        Item {
            id: host
            anchors.fill: parent

            Shortcut {
                sequence: "Ctrl+Q"
                enabled: !gm.available || root.testMode
                onActivated: Qt.quit()
            }
            Shortcut {
                sequences: ["F2", "Alt+S"]
                enabled: gm.canSubmit
                onActivated: gm.facade.cycleSession()
            }
            Shortcut {
                sequences: ["F3", "Alt+T"]
                onActivated: gm.facade.toggleScheme()
            }
            Shortcut {
                sequences: ["F4", "Alt+U"]
                enabled: gm.canSubmit
                onActivated: gm.facade.cycleUser()
            }

            QtObject {
                id: fieldUi
                readonly property bool empty: secretField.empty
                readonly property bool fieldFocused: secretField.activeFocus
            }

            Loader {
                id: greeterLoader
                anchors.fill: parent
                active: !root.forceFallback && tokenLoader.ok
                sourceComponent: Greeter {
                    greeter: gm.facade
                    ui: fieldUi
                }
                onStatusChanged: if (status === Loader.Error) console.warn("shellf greeter: Greeter.qml failed to load; using fallback")
            }

            Loader {
                id: fallbackLoader
                anchors.fill: parent
                active: !root.uiLoaded
                sourceComponent: GreeterFallback {
                    greeter: gm.facade
                    ui: fieldUi
                }
            }

            SecretField {
                id: secretField
                slot: win.activeView ? (win.activeView.secretSlot ?? null) : null
                style: win.activeView ? (win.activeView.secretStyle ?? ({})) : ({})
                secret: !gm.echoResponse
                clearOnEsc: false
                readOnly: !gm.canSubmit
                onSubmitted: {
                    if (!gm.canSubmit) return;
                    gm.submitSecret(secretField.take());
                }
                onEscaped: {
                    if (!secretField.empty) {
                        secretField.text = "";
                        return;
                    }
                    gm.cancelPromptSession();
                }
                onTabbed: {
                    if (win.activeView && typeof win.activeView.focusUser === "function") win.activeView.focusUser();
                }
                onCapsSeen: (on) => { gm.capsOn = on; }
                Component.onCompleted: Qt.callLater(() => secretField.forceActiveFocus())
            }
        }
    }

    IpcHandler {
        target: "greeter"
        function status(): string {
            if (gm.available && !root.testMode) return "refused";
            return JSON.stringify(gm.statusObject(root.uiLoaded, root.fallbackActive));
        }
        function setScheme(s: string): string {
            if (gm.available && !root.testMode) return "refused";
            if (s !== "light" && s !== "dark") return "invalid";
            gm.scheme = s;
            return "ok";
        }
        function submitTest(user: string, password: string): string {
            if (!root.testMode) return "refused";
            gm.username = user;
            gm.submitSecret(password);
            return "ok";
        }
        function quit(): string {
            if (gm.available && !root.testMode) return "refused";
            Qt.callLater(Qt.quit);
            return "ok";
        }
    }
}
