pragma ComponentBehavior: Bound

import QtQuick
import Quickshell
import Quickshell.Networking
import "lib"
import "normalize.mjs" as N

// NetworkManager via Quickshell.Networking, normalized. Event-driven; no polling.
// Actions (Stage 3b): Wi-Fi on/off, connect to a known network, disconnect, scan while a
// popover shows the list, join a new network (with its password, from presentation/NetworkJoin.qml);
// enterprise networks and anything else hand off to nmtui in a terminal.
// With dryRun the NM-changing ones are recorded in `last`, not done (scan is harmless).
Scope {
    id: root
    required property int readyMs
    required property bool dryRun
    required property var terminal   // config apps.terminal
    property var sharedTerminal: null
    property string skipEnv: ""
    readonly property var activeTerm: sharedTerminal ?? ownTerm

    property string lastError: ""
    property var last: null          // { action, name, dryRun }

    // The join in progress: { name, state: "prompt" | "checking" | "retry", error, tries }, or null.
    property var joining: null
    property bool joinFresh: false   // no saved profile before this join: cancelling forgets the one it made
    property bool joinSent: false    // a password was handed to NetworkManager
    property string asked: ""        // the known network last connected by hand: only that may ask for a new password
    property bool scanOpen: false
    // Quickshell lists unknown networks only while it scans, so a join keeps the scan on after
    // the popover has closed: the network would be gone before its password was typed.
    onJoiningChanged: applyScan()
    function applyScan() { for (const d of wifiDevices()) d.scannerEnabled = scanOpen || joining !== null; }
    function joinState(state, error) {
        joining = { name: joining.name, state, error, tries: joining.tries + (state === "retry" ? 1 : 0) };
    }
    Timer {
        id: joinWait
        interval: 60000   // NetworkManager gives up on a password after about 25 s, then waits for an address
        onTriggered: if (root.joining) root.joinState("retry", `no connection within ${interval / 1000} s`)
    }
    Connections {
        target: Networking
        function onWifiEnabledChanged() {
            if (!Networking.wifiEnabled && root.joining) {
                joinWait.stop();
                root.joining = null;
            }
        }
    }

    // Plain loops, not flatMap: a `var` property holding a one-element array of QObjects came
    // back as the object itself (0.3.2 / Qt 6.12.1: "flatMap of object WifiDevice is not a
    // function"), so nothing here keeps device arrays in properties.
    function wifiDevices() { return Array.from(Networking.devices.values).filter(d => d.type === DeviceType.Wifi); }
    readonly property var wifiNetworks: {
        const out = [];
        for (const d of Array.from(Networking.devices.values)) {
            if (d.type !== DeviceType.Wifi) continue;
            for (const n of Array.from(d.networks.values)) out.push(n);
        }
        return out;
    }

    Tool {
        id: ownTerm
        enabled: root.sharedTerminal === null
        argv: root.terminal
        skipEnv: root.skipEnv
    }
    Connections {
        target: root.activeTerm
        function onFailed(m) { root.lastError = m; }
    }

    // A failed connect reports through the network's own signal.
    Variants {
        model: root.wifiNetworks
        Connections {
            required property var modelData
            target: modelData
            function onConnectedChanged() {
                if (!modelData.connected) return;
                if (root.asked === modelData.name) root.asked = "";
                if (root.joining && root.joining.name === modelData.name) {
                    joinWait.stop();
                    root.joining = null;
                }
            }
            function onConnectionFailed(reason) {
                const name = modelData.name;
                const byHand = root.asked === name;
                if (byHand) root.asked = "";
                if (root.joining && root.joining.name === name) {
                    if (root.joining.state !== "checking") return;
                    joinWait.stop();
                    root.joinState("retry", N.joinFailText(reason));
                    return;
                }
                // A known network whose password has changed: ask for the new one.
                if (byHand && !root.joining && N.NM_FAIL_REASONS[reason] === "NoSecrets" && ["psk", "sae"].includes(N.wifiAuth(modelData.security))) {
                    root.joinFresh = false;
                    root.joinSent = false;
                    root.joining = { name, state: "retry", error: "the saved password did not work", tries: 1 };
                    return;
                }
                root.lastError = `connect ${modelData.name}: ${N.NM_FAIL_REASONS[reason] ?? reason}`;
            }
        }
    }

    function act(id, arg) {
        lastError = "";
        if (id === "nmtui") return activeTerm.launch(["nmtui"]);
        if (id === "setup") return activeTerm.launch(["nmtui", "connect", arg.name]);
        if (id === "scan") {
            scanOpen = arg.on;
            applyScan();
            return "";
        }
        if (id === "join" || id === "joinSubmit" || id === "joinCancel") return actJoin(id, arg);
        const n = wifiNetworks.find(x => x.name === arg.name && (id !== "connect" || x.known) && (id !== "disconnect" || x.connected));
        if ((id === "connect" || id === "disconnect") && !n) return `no Wi-Fi network ${arg.name}`;
        if (!["toggleWifi", "connect", "disconnect"].includes(id)) return `unknown network action ${id}`;
        last = { action: id, name: arg.name ?? "", dryRun };
        if (dryRun) {
            console.info(`shellf network: dry run, not doing ${id} ${arg.name ?? ""}`);
            return "";
        }
        if (id === "toggleWifi") Networking.wifiEnabled = !Networking.wifiEnabled;
        else if (id === "connect") { asked = arg.name; n.connect(); }
        else n.disconnect();
        return "";
    }

    function actJoin(id, arg) {
        const n = wifiNetworks.find(x => x.name === arg.name) ?? null;
        if (id === "join") {
            if (!n) return `no Wi-Fi network ${arg.name}`;
            if (N.wifiAuth(n.security) !== "open") {
                joinFresh = !n.known;
                joinSent = false;
                joining = { name: n.name, state: "prompt", error: "", tries: 0 };
                return "";
            }
            last = { action: "join", name: n.name, dryRun };
            if (!dryRun) n.connect();
            return "";
        }
        if (!joining || joining.name !== arg.name) return "no password prompt open for this network";
        if (id === "joinCancel") {
            const checking = joining.state === "checking";
            joinWait.stop();
            joining = null;
            // Forgetting drops the half-made connection too, and leaves NetworkManager free to go
            // back to a known network (a disconnect would keep the device down).
            if (n && joinSent && !dryRun) {
                if (joinFresh && n.known) n.forget();
                else if (checking) n.disconnect();
            }
            return "";
        }
        if (joining.state === "checking") return "already connecting";
        const why = n ? N.pskProblem(N.wifiAuth(n.security), arg.password) : "the network went out of range";
        if (why) { joinState("retry", why); return ""; }
        last = { action: "join", name: n.name, dryRun };
        if (dryRun) {
            console.info(`shellf network: dry run, not joining ${n.name}`);
            joining = null;
            return "";
        }
        joinSent = true;
        joinState("checking", "");
        joinWait.restart();
        n.connectWithPsk(arg.password);
        return "";
    }

    Deadline {
        id: deadline
        ms: root.readyMs
        Component.onCompleted: arm()
    }

    readonly property var value: {
        // The backend is chosen synchronously when Networking is created.
        if (Networking.backend === NetworkBackendType.None) {
            return { status: "ready", backend: "None", devices: [] };
        }
        // Quickshell 0.3.2 only creates Wi-Fi and Ethernet devices (NM's loopback, wifi-p2p
        // etc. never appear), but filter anyway so loopback can't count as a device.
        const devices = Array.from(Networking.devices.values)
            .filter(d => d.type === DeviceType.Wifi || d.type === DeviceType.Wired);
        // Devices arrive asynchronously once NM answers. "None yet" and "none at all" look
        // the same, so wait for the deadline, then call it absent (recovers if one appears).
        if (devices.length === 0 && !deadline.expired) return { status: "loading" };
        return Object.assign({ status: "ready" }, N.normalizeNetwork({
            backend: Networking.backend,
            wifiEnabled: Networking.wifiEnabled,
            connectivity: Networking.connectivity,
            canCheckConnectivity: Networking.canCheckConnectivity,
            connectivityCheckEnabled: Networking.connectivityCheckEnabled,
            devices: devices.map(d => ({
                type: d.type,
                name: d.name,
                state: d.state,
                connected: d.connected,
                hasLink: d.type === DeviceType.Wired ? d.hasLink : false,
                networks: d.type === DeviceType.Wifi
                    ? d.networks.values.map(n => ({ name: n.name, connected: n.connected, signalStrength: n.signalStrength,
                        known: n.known, security: n.security, state: n.state }))
                    : [],
            })),
        }), { terminal: activeTerm.status, lastError, last, joining });
    }
}
