import QtQuick
import Quickshell
import Quickshell.Networking
import "lib"
import "normalize.mjs" as N

// NetworkManager via Quickshell.Networking, normalized. Event-driven; no polling.
Scope {
    id: root
    required property int readyMs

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
        const devices = Networking.devices.values;
        // Devices arrive asynchronously once NM answers.
        if (devices.length === 0) {
            if (deadline.expired) return { status: "error", error: `NetworkManager reported no devices within ${deadline.ms} ms` };
            return { status: "loading" };
        }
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
                    ? d.networks.values.filter(n => n.connected).map(n => ({ name: n.name, connected: true, signalStrength: n.signalStrength }))
                    : [],
            })),
        }));
    }
}
