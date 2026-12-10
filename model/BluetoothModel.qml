pragma ComponentBehavior: Bound

import QtQuick
import Quickshell
import Quickshell.Bluetooth
import "lib"

// BlueZ through Quickshell.Bluetooth (D-Bus events, no polling). Quickshell only logs when
// BlueZ isn't there, so one bounded busctl probe goes first and the singleton is touched
// only if org.bluez answered. Power and connect/disconnect of paired devices are done
// here; pairing hands off (it needs an agent): blueman-manager if installed, else
// bluetoothctl in the terminal. With dryRun, power/connect/disconnect are recorded only.
Scope {
    id: root
    required property int readyMs
    required property int processMs
    required property bool dryRun
    required property var terminal   // config apps.terminal
    property string skipEnv: ""
    property var sharedTerminal: null
    readonly property var activeTerm: sharedTerminal ?? ownTerm

    property string probe: "loading" // loading | ok | absent
    property string probeError: ""
    property string lastError: ""
    property var last: null

    readonly property var bt: loader.item
    readonly property var adapter: bt ? bt.adapter : null
    readonly property var devices: adapter ? Array.from(adapter.devices.values) : []

    property bool seen: false
    onAdapterChanged: {
        if (adapter) seen = true;
        else if (seen) deadline.arm();
    }

    // Adapter and device enums, in order (types file, 0.3.2).
    readonly property var adapterStates: ["Disabled", "Enabled", "Enabling", "Disabling", "Blocked"]
    readonly property var deviceStates: ["Disconnected", "Connected", "Disconnecting", "Connecting"]

    Deadline {
        id: deadline
        ms: root.readyMs
    }

    readonly property var value: {
        if (probe === "loading") return { status: "loading" };
        if (probe === "absent") return { status: "unavailable", error: probeError };
        // BlueZ runs but lists no adapter (yet): loading until the deadline, then absent.
        // One that was there and is gone (a USB chip that didn't come back from suspend) is a failure.
        if (!adapter) return !deadline.expired ? { status: "loading" } : { status: seen ? "gone" : "absent" };
        return {
            status: "ready",
            enabled: adapter.enabled,
            adapterState: adapterStates[adapter.state] ?? "Disabled",
            devices: devices.map(d => ({
                address: d.address, name: d.name || d.deviceName || d.address,
                paired: d.paired, connected: d.connected,
                state: deviceStates[d.state] ?? "Disconnected",
                battery: d.batteryAvailable ? Math.round(d.battery * 100) : null,
            })),
            pairTool: blueman.status === "ok" ? "ok" : blueman.status === "loading" || activeTerm.status === "loading" ? "loading" : activeTerm.status,
            pairToolName: blueman.status === "ok" ? "blueman" : "bluetoothctl",
            lastError, last,
        };
    }

    function act(id, arg) {
        lastError = "";
        if (id === "pair") return blueman.status === "ok" ? blueman.launch([]) : activeTerm.launch(["bluetoothctl"]);
        if (!adapter) return "no Bluetooth adapter";
        const d = devices.find(x => x.address === arg.address);
        if (id !== "togglePower" && !d) return `no Bluetooth device ${arg.address}`;
        if (!["togglePower", "connect", "disconnect"].includes(id)) return `unknown Bluetooth action ${id}`;
        last = { action: id, address: arg.address ?? "", dryRun };
        if (dryRun) {
            console.info(`shellf bluetooth: dry run, not doing ${id} ${arg.address ?? ""}`);
            return "";
        }
        if (id === "togglePower") adapter.enabled = !adapter.enabled;
        else if (id === "connect") d.connect();
        else d.disconnect();
        return "";
    }

    Tool {
        id: blueman
        enabled: root.probe === "ok"
        skipEnv: root.skipEnv
        onFailed: (m) => { root.lastError = m; }
        argv: ["blueman-manager"]
        ms: root.processMs
    }
    Tool {
        id: ownTerm
        enabled: root.sharedTerminal === null
        argv: root.terminal
        ms: root.processMs
    }
    Connections {
        target: root.activeTerm
        function onFailed(m) { root.lastError = m; }
    }

    Command {
        ms: root.processMs
        // `busctl status` names the owner of org.bluez; it fails if nothing owns it.
        Component.onCompleted: run(["busctl", "--system", `--timeout=${Math.max(1, Math.floor(root.processMs / 2000))}`, "status", "org.bluez"], r => {
            if (r.code === 0) { root.probe = "ok"; return; }
            root.probe = "absent";
            root.probeError = r.timedOut ? `BlueZ did not answer within ${root.processMs} ms`
                : `BlueZ (bluetooth.service) is not running: ${r.err || "busctl exit " + r.code}`;
        })
    }

    LazyLoader {
        id: loader
        active: root.probe === "ok"
        onItemChanged: if (item) deadline.arm()
        Scope {
            readonly property var adapter: Bluetooth.defaultAdapter
        }
    }
}
