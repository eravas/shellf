pragma ComponentBehavior: Bound

import QtQuick
import Quickshell
import Quickshell.Networking
import "lib"
import "normalize.mjs" as N

// NetworkManager via Quickshell.Networking, normalized. Event-driven; no polling.
// Actions (Stage 3b): Wi-Fi on/off, connect to a known network, disconnect, scan while a
// popover shows the list; new networks and anything else hand off to nmtui in a terminal.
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
            function onConnectionFailed(reason) {
                root.lastError = `connect ${modelData.name}: ${N.NM_FAIL_REASONS[reason] ?? reason}`;
            }
        }
    }

    function act(id, arg) {
        lastError = "";
        if (id === "nmtui") return activeTerm.launch(["nmtui"]);
        if (id === "setup") return activeTerm.launch(["nmtui", "connect", arg.name]);
        if (id === "scan") {
            for (const d of wifiDevices()) d.scannerEnabled = arg.on;
            return "";
        }
        const n = wifiNetworks.find(x => x.name === arg.name && (id !== "connect" || x.known) && (id !== "disconnect" || x.connected));
        if ((id === "connect" || id === "disconnect") && !n) return `no Wi-Fi network ${arg.name}`;
        if (!["toggleWifi", "connect", "disconnect"].includes(id)) return `unknown network action ${id}`;
        last = { action: id, name: arg.name ?? "", dryRun };
        if (dryRun) {
            console.info(`shellf network: dry run, not doing ${id} ${arg.name ?? ""}`);
            return "";
        }
        if (id === "toggleWifi") Networking.wifiEnabled = !Networking.wifiEnabled;
        else if (id === "connect") n.connect();
        else n.disconnect();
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
        }), { terminal: activeTerm.status, lastError, last });
    }
}
