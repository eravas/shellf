pragma ComponentBehavior: Bound

import QtQuick
import Quickshell
import Quickshell.Services.Pipewire
import "lib"
import "normalize.mjs" as N
import "levels.mjs" as L

// The default audio sink, or with `source: true` the default source (microphone).
// PipeWire through Quickshell: property events, no polling. If
// Quickshell's PipeWire isn't ready by the deadline (it connects once, at start, and
// doesn't retry: an ERROR line and `ready` false; probe, 0.3.2), `wpctl` is the fallback:
// read once, then again after each action, so outside changes aren't seen in that mode.
// Levels (Stage 10c): `set {percent}` and `step {delta}` share one path, setPercent(), which
// writes through whichever back end is active; LatestWins keeps one write in flight and only
// the newest target waiting (PipeWire: one write per event-loop turn; wpctl: one run).
Scope {
    id: root
    required property int readyMs
    required property int processMs
    property bool source: false
    property var sharedMixer: null
    readonly property var activeMixer: sharedMixer ?? ownMixer
    readonly property string wpTarget: source ? "@DEFAULT_AUDIO_SOURCE@" : "@DEFAULT_AUDIO_SINK@"

    // `sink` is the default node in this direction (named for the output case).
    readonly property var sink: source ? Pipewire.defaultAudioSource : Pipewire.defaultAudioSink
    // Hardware nodes in this direction (not application streams), for choosing the default.
    readonly property var nodes: Pipewire.ready
        ? Array.from(Pipewire.nodes.values).filter(n => n.audio && !n.isStream && n.isSink === !root.source) : []
    // Node audio properties are only live while a tracker binds the node.
    PwObjectTracker { objects: root.sink ? [root.sink] : [] }
    readonly property bool pw: Pipewire.ready && sink !== null && sink.ready && sink.audio !== null && Number.isFinite(sink.audio.volume)

    property var fb: ({ status: "loading" })   // the wpctl reading
    property string lastError: ""
    property bool rereadQueued: false   // a fallback read was asked for while one ran
    readonly property string mixer: activeMixer.status   // pavucontrol-qt: loading | ok | absent

    Deadline {
        id: deadline
        ms: root.readyMs
        Component.onCompleted: arm()
        onExpiredChanged: if (expired && !root.pw && !Pipewire.ready) root.readFallback()
    }

    readonly property var value: {
        const common = { lastError, mixer };
        if (pw) {
            return Object.assign({ status: "ready", backend: "pipewire",
                percent: Math.round(sink.audio.volume * 100), muted: sink.audio.muted,
                sink: sink.description || sink.nickname || sink.name, sinkName: sink.name,
                devices: nodes.map(n => ({ name: n.name, description: n.description || n.nickname || n.name })) }, common);
        }
        if (!deadline.expired) return { status: "loading" };
        // PipeWire answered but there's no default sink: a machine without audio output.
        if (Pipewire.ready) return Object.assign({ status: "absent", backend: "pipewire" }, common);
        return Object.assign({ backend: "wpctl" }, fb, common);
    }

    function act(id, arg) {
        lastError = "";
        if (id === "retry") {
            readFallback();
            return "";
        }
        if (id === "openMixer") {
            return activeMixer.launch([]);
        }
        if (id === "setDevice") {
            // Quickshell sets PipeWire's configured default (default.configured.audio.*).
            const n = nodes.find(x => x.name === arg.name);
            if (!Pipewire.ready || !n) return `no audio device ${arg.name}`;
            if (source) Pipewire.preferredDefaultAudioSource = n;
            else Pipewire.preferredDefaultAudioSink = n;
            return "";
        }
        const v = value;
        if (id === "set" || id === "step") {
            if (v.status !== "ready") return "volume isn't ready";
            return setPercent(id === "set" ? arg.percent : L.stepTarget(v.percent, arg.delta, L.VOLUME));
        }
        if (id !== "toggleMute") return `unknown volume action ${id}`;
        if (pw) {
            sink.audio.muted = !sink.audio.muted;
            return "";
        }
        if (muteCmd.busy) return "wpctl is busy";
        const argv = ["wpctl", "set-mute", root.wpTarget, "toggle"];
        muteCmd.run(argv, r => {
            if (r.code !== 0 || r.timedOut) root.lastError = describe(argv, r);
            root.readFallback();
        });
        return "";
    }

    // The one write path for a level, from `set` and from `step`.
    function setPercent(p) {
        levelWriter.submit(p);
        return "";
    }
    LatestWins {
        id: levelWriter
        writer: (t, done) => {
            if (root.pw) {
                // The property write doesn't report completion; one per event-loop turn.
                root.sink.audio.volume = t / 100;
                Qt.callLater(done);
                return;
            }
            const argv = ["wpctl", "set-volume", root.wpTarget, (t / 100).toFixed(2)];
            if (!setCmd.run(argv, r => {
                if (r.code !== 0 || r.timedOut) root.lastError = root.describe(argv, r);
                done();
            })) { root.lastError = "wpctl set-volume is busy"; done(); }
        }
        onSettled: if (!root.pw) root.readFallback()
    }

    function describe(argv, r) {
        return r.timedOut ? `${argv.slice(0, 2).join(" ")}: no answer within ${cmd.ms} ms` : `${argv.slice(0, 2).join(" ")}: ${r.err || "exit " + r.code}`;
    }

    // get-volume, then inspect for the sink's name; one bounded command at a time.
    function readFallback() {
        if (cmd.busy) { rereadQueued = true; return; }
        const vol = ["wpctl", "get-volume", root.wpTarget];
        cmd.run(vol, r => {
            const v = r.code === 0 && !r.timedOut ? N.parseWpctlVolume(r.out) : null;
            if (!v) {
                root.fb = { status: "error", error: `PipeWire not ready within ${root.readyMs} ms; ${describe(vol, r.code === 0 ? { code: 0, err: "unreadable output: " + r.out.trim() } : r)}` };
                if (root.rereadQueued) { root.rereadQueued = false; root.readFallback(); }
                return;
            }
            const insp = ["wpctl", "inspect", root.wpTarget];
            cmd.run(insp, r2 => {
                root.fb = Object.assign({ status: "ready", sink: N.parseWpctlDescription(r2.out), sinkName: "" }, v);
                if (root.rereadQueued) { root.rereadQueued = false; root.readFallback(); }
            });
        });
    }

    Command {
        id: cmd
        ms: root.processMs
    }
    Command {
        id: setCmd
        ms: root.processMs
    }
    Command {
        id: muteCmd
        ms: root.processMs
    }
    Tool {
        id: ownMixer
        enabled: root.sharedMixer === null
        argv: ["pavucontrol-qt"]
        ms: root.processMs
    }
    Connections {
        target: root.activeMixer
        function onFailed(m) { root.lastError = m; }
    }
}
