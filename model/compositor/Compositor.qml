pragma ComponentBehavior: Bound

import QtQuick
import Quickshell
import Quickshell.Io
import Quickshell.WindowManager
import "../lib"

// Picks one workspace adapter and re-exposes its plain `value`.
//   1. Hyprland, only if its request socket answers `j/version` (an inherited
//      HYPRLAND_INSTANCE_SIGNATURE alone isn't enough).
//   2. ext-workspace, if WindowManager lists workspaces before the deadline.
//   3. none → `unavailable`.
// Config `compositor: "none"` skips the probes (Stage 10d): dwl and other compositors with
// neither IPC; the workspace contract says unavailable, everything else works.
// Tests only: SHELLF_WORKSPACE_FIXTURE=<json file> replaces every adapter with
// FixtureAdapter (the file's workspaces, followed live), e.g. several active slots on one
// output as MangoWC's tags give.
// Only the chosen adapter is loaded, so the Hyprland singleton is never touched otherwise.
Scope {
    id: root
    required property string mode // config `compositor`: auto | hyprland | ext-workspace
    property bool enabled: true
    required property int readyMs
    required property int processMs
    required property var names
    readonly property string fixture: Quickshell.env("SHELLF_WORKSPACE_FIXTURE") || ""

    property string kind: ""      // "" while detecting
    property string phase: "idle" // idle | hypr | ext | done
    property string reason: ""
    property var hyprDirs: []
    property int hyprAttempt: 0

    readonly property var capabilities: ({
        workspaces: kind === "hyprland" || kind === "ext-workspace" || kind === "fixture",
        focusedOutput: kind === "hyprland" || kind === "fixture",
        layout: kind === "hyprland" || (kind === "ext-workspace" && (Quickshell.env("MANGO_INSTANCE_SIGNATURE") || "") !== ""),
        capsLock: kind === "hyprland",
    })

    readonly property var value: {
        if (kind === "") return { status: "loading", kind: "", focusedOutput: null, workspaces: [], error: "" };
        if (kind === "none") return { status: "unavailable", kind: "none", focusedOutput: null, workspaces: [], error: reason };
        const item = kind === "hyprland" ? hyprLoader.item : kind === "fixture" ? fixLoader.item : extLoader.item;
        return item ? item.value : { status: "loading", kind, focusedOutput: null, workspaces: [], error: "" };
    }

    // A workspace action from one bar's contract. "" or an error.
    function activate(output, slot) {
        const item = kind === "hyprland" ? hyprLoader.item : kind === "ext-workspace" ? extLoader.item : kind === "fixture" ? fixLoader.item : null;
        return item ? item.activate(output, slot) : "no workspace adapter";
    }

    function choose(k, why) {
        probe.connected = false;
        hyprDeadline.stop();
        extDeadline.stop();
        phase = "done";
        reason = why;
        kind = k;
        console.info(`shellf compositor: selected ${k} (${why})`);
    }

    function start() {
        kind = "";
        if (fixture !== "") return choose("fixture", `SHELLF_WORKSPACE_FIXTURE ${fixture}`);
        if (mode === "none") return choose("none", "forced by config (compositor: none)");
        if (mode === "hyprland") return choose("hyprland", "forced by config");
        if (mode === "ext-workspace") return choose("ext-workspace", "forced by config");
        const sig = Quickshell.env("HYPRLAND_INSTANCE_SIGNATURE") || "";
        if (sig === "") return probeExt("HYPRLAND_INSTANCE_SIGNATURE unset");
        // The same two places Quickshell's own Hyprland IPC looks.
        hyprDirs = [`${Quickshell.env("XDG_RUNTIME_DIR")}/hypr/${sig}`, `/tmp/hypr/${sig}`];
        hyprAttempt = 0;
        probeHypr();
    }

    function probeHypr() {
        phase = "hypr";
        probe.answered = false;
        probe.path = `${hyprDirs[hyprAttempt]}/.socket.sock`;
        // Arm first: a missing socket fails synchronously inside `connected = true`.
        hyprDeadline.arm();
        probe.connected = true;
    }

    // Called on the next event-loop turn (Qt.callLater), never from inside the Socket's
    // own signal, so the probe isn't restarted re-entrantly.
    function hyprFailed(attempt, why) {
        if (phase !== "hypr" || attempt !== hyprAttempt) return;
        probe.connected = false;
        hyprDeadline.stop();
        hyprAttempt += 1;
        if (hyprAttempt < hyprDirs.length) return probeHypr();
        probeExt(`Hyprland socket: ${why}`);
    }

    function probeExt(why) {
        phase = "ext";
        reason = why;
        extDeadline.arm();
        checkExt();
    }

    function checkExt() {
        if (phase === "ext" && Array.from(WindowManager.windowsets).length > 0) choose("ext-workspace", `${reason}; ext-workspace lists workspaces`);
    }

    onEnabledChanged: if (enabled && phase === "idle") start()
    onModeChanged: if (enabled && phase !== "idle") start()
    Component.onCompleted: if (enabled) start()

    Socket {
        id: probe
        property bool answered: false
        onConnectionStateChanged: {
            if (connected) {
                write("j/version");
                flush();
            }
        }
        // Hyprland closes the socket after replying (error 1, PeerClosed); that's expected.
        onError: e => {
            if (!answered) Qt.callLater(root.hyprFailed, root.hyprAttempt, `socket error ${e}`);
        }
        parser: SplitParser {
            splitMarker: ""
            onRead: data => {
                if (root.phase === "hypr" && data.indexOf('"version"') >= 0) {
                    probe.answered = true;
                    root.choose("hyprland", "socket answered j/version");
                }
            }
        }
    }

    Deadline {
        id: hyprDeadline
        ms: root.processMs
        onExpiredChanged: if (expired) root.hyprFailed(root.hyprAttempt, `no reply within ${ms} ms`)
    }

    Deadline {
        id: extDeadline
        ms: root.readyMs
        onExpiredChanged: if (expired && root.phase === "ext") root.choose("none", `${root.reason}; no ext-workspace workspaces within ${ms} ms`)
    }

    // `windowsets` is a bindable property with no notify signal, so a binding (not
    // Connections) follows it. Only evaluated in the ext phase, so WindowManager isn't
    // touched before.
    readonly property int extCount: phase === "ext" ? Array.from(WindowManager.windowsets).length : 0
    onExtCountChanged: Qt.callLater(checkExt) // deferred: checkExt() changes `phase`, which this binding reads

    LazyLoader {
        id: hyprLoader
        active: root.kind === "hyprland"
        HyprlandAdapter { readyMs: root.readyMs }
    }

    LazyLoader {
        id: extLoader
        active: root.kind === "ext-workspace"
        ExtWorkspaceAdapter {
            readyMs: root.readyMs
            names: root.names
        }
    }

    LazyLoader {
        id: fixLoader
        active: root.kind === "fixture"
        FixtureAdapter { path: root.fixture }
    }
}
