import QtQuick
import Quickshell
import Quickshell.Services.UPower
import "lib"
import "normalize.mjs" as N

// UPower's display device, normalized. Pushed by D-Bus property changes; no polling.
Scope {
    id: root
    required property int readyMs

    readonly property var dev: UPower.displayDevice
    readonly property bool ready: dev !== null && dev.ready

    Deadline {
        id: deadline
        ms: root.readyMs
        Component.onCompleted: arm()
    }

    readonly property var value: {
        if (ready) {
            return Object.assign({ status: "ready" }, N.normalizeBattery({
                isLaptopBattery: dev.isLaptopBattery,
                percentage: dev.percentage,
                state: dev.state,
                timeToEmpty: dev.timeToEmpty,
                timeToFull: dev.timeToFull,
                onBattery: UPower.onBattery,
            }));
        }
        // Quickshell can't tell "UPower missing" from "UPower slow", so this is `error`.
        if (deadline.expired) return { status: "error", error: `UPower did not become ready within ${deadline.ms} ms` };
        return { status: "loading" };
    }
}
