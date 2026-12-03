pragma ComponentBehavior: Bound

import QtQuick
import Quickshell
import Quickshell.Services.Pipewire
import "lib"
import "normalize.mjs" as N

// The default audio sink, or with `source: true` the default source (microphone).
// PipeWire through Quickshell: property events, no polling. If
// Quickshell's PipeWire isn't ready by the deadline (it connects once, at start, and
// doesn't retry: an ERROR line and `ready` false; probe, 0.3.2), `wpctl` is the fallback:
// read once, then again after each action, so outside changes aren't seen in that mode.
Scope {
    id: root
    required property int readyMs
    required property int processMs
    property bool source: false
    readonly property string wpTarget: source ? "@DEFAULT_AUDIO_SOURCE@" : "@DEFAULT_AUDIO_SINK@"

    // `sink` is the default node in this direction (named for the output case).
    readonly property var sink: source ? Pipewire.defaultAudioSource : Pipewire.defaultAudioSink
    // Hardware nodes in this direction (not application streams), for choosing the default.
    readonly property var nodes: Pipewire.ready
        ? Array.from(Pipewire.nodes.values).filter(n => n.audio && !n.isStream && n.isSink === !root.source) : []
    // Node audio properties are only live while a tracker binds the node.
    PwObjectTracker { objects: root.sink ? [root.sink] : [] }
    readonly property bool pw: Pipewire.ready && sink !== null && sink.ready && sink.audio !== null

    property var fb: ({ status: "loading" })   // the wpctl reading
    property string lastError: ""
    readonly property string mixer: mixerTool.status   // pavucontrol: loading | ok | absent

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
            return mixerTool.launch([]);
        }
        if (id === "setDevice") {
            // Quickshell sets PipeWire's configured default (default.configured.audio.*).
            const n = nodes.find(x => x.name === arg.name);
            if (!pw || !n) return `no audio device ${arg.name}`;
            if (source) Pipewire.preferredDefaultAudioSource = n;
            else Pipewire.preferredDefaultAudioSink = n;
            return "";
        }
        const v = value;
        if (pw) {
            if (id === "toggleMute") sink.audio.muted = !sink.audio.muted;
            else if (id === "step") sink.audio.volume = N.stepPercent(v.percent, arg.delta) / 100;
            else return `unknown volume action ${id}`;
            return "";
        }
        if (cmd.busy) return "wpctl is busy";
        const argv = id === "toggleMute" ? ["wpctl", "set-mute", root.wpTarget, "toggle"]
            : id === "step" ? ["wpctl", "set-volume", root.wpTarget, (N.stepPercent(v.percent, arg.delta) / 100).toFixed(2)]
            : null;
        if (!argv) return `unknown volume action ${id}`;
        cmd.run(argv, r => {
            if (r.code !== 0 || r.timedOut) root.lastError = describe(argv, r);
            root.readFallback();
        });
        return "";
    }

    function describe(argv, r) {
        return r.timedOut ? `${argv.slice(0, 2).join(" ")}: no answer within ${cmd.ms} ms` : `${argv.slice(0, 2).join(" ")}: ${r.err || "exit " + r.code}`;
    }

    // get-volume, then inspect for the sink's name; one bounded command at a time.
    function readFallback() {
        if (cmd.busy) return;
        const vol = ["wpctl", "get-volume", root.wpTarget];
        cmd.run(vol, r => {
            const v = r.code === 0 && !r.timedOut ? N.parseWpctlVolume(r.out) : null;
            if (!v) {
                root.fb = { status: "error", error: `PipeWire not ready within ${root.readyMs} ms; ${describe(vol, r.code === 0 ? { code: 0, err: "unreadable output: " + r.out.trim() } : r)}` };
                return;
            }
            const insp = ["wpctl", "inspect", root.wpTarget];
            cmd.run(insp, r2 => {
                root.fb = Object.assign({ status: "ready", sink: N.parseWpctlDescription(r2.out), sinkName: "" }, v);
            });
        });
    }

    Command {
        id: cmd
        ms: root.processMs
    }
    Tool {
        id: mixerTool
        onFailed: (m) => { root.lastError = m; }
        argv: ["pavucontrol"]
        ms: root.processMs
    }
}
