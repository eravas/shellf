pragma ComponentBehavior: Bound

import QtQuick
import Quickshell
import Quickshell.Io
import "model"
import "presentation"
import "presentation/common"

// Standalone greetd + cage greeter composition root. Installed to /usr/share/shellf/greeter.qml
// so the unprivileged `greeter` user can launch it via:
//   cage -s -- qs -p /usr/share/shellf/greeter.qml
// Wires GreeterModel (auth, discovery, facade) to skins/brut/Greeter.qml or GreeterFallback.qml.
ShellRoot {
    id: root

    readonly property bool testMode: Quickshell.env("SHELLF_GREETER_TEST") === "1"
    readonly property string forcedSkin: Quickshell.env("SHELLF_GREETER_SKIN") || ""
    readonly property bool forceFallback: forcedSkin === "fallback" || forcedSkin === "none"
    readonly property bool skinLoaded: skinLoader.status === Loader.Ready && skinLoader.item !== null
    readonly property bool fallbackActive: fallbackLoader.status === Loader.Ready && fallbackLoader.item !== null

    GreeterModel {
        id: gm
        testMode: root.testMode
        dryRun: Quickshell.env("SHELLF_DRY_RUN") === "1"
        initialScheme: Quickshell.env("SHELLF_GREETER_SCHEME") === "dark" ? "dark" : "light"
        backgroundImage: Quickshell.env("SHELLF_GREETER_BG") || ""
        onClearSecretRequested: secretField.text = ""
        onFocusSecretRequested: secretField.forceActiveFocus()
        onFocusUserRequested: if (win.activeView && typeof win.activeView.focusUser === "function") win.activeView.focusUser()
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
                enabled: !gm.available || root.testMode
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
                    setSource(host.skinFileUrl("skins/brut/Brut.qml"), { scheme: gm.scheme });
                }
                Component.onCompleted: reloadData()
                onActiveChanged: reloadData()
                Binding { target: brutData.item; property: "scheme"; value: gm.scheme; when: brutData.status === Loader.Ready }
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
                    setSource(host.skinFileUrl("skins/brut/Greeter.qml"), { greeter: gm.facade, ui: fieldUi });
                }
                onWantActiveChanged: syncSkin()
                Component.onCompleted: syncSkin()
                onStatusChanged: if (status === Loader.Error) console.warn("shellf greeter: brut Greeter.qml failed to load; using fallback")
            }

            Loader {
                id: fallbackLoader
                anchors.fill: parent
                active: !root.skinLoaded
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

    // ---- IPC status & test hooks (submitTest/quit refused outside preview or test mode)
    IpcHandler {
        target: "greeter"
        function status(): string {
            return JSON.stringify(gm.statusObject(root.skinLoaded, root.fallbackActive));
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
