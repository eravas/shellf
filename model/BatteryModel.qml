import QtQuick
import Quickshell
import Quickshell.Io
import Quickshell.Services.UPower
import "lib"
import "normalize.mjs" as N

// UPower's display device, normalized. Pushed by D-Bus property changes; no polling.
Scope {
    id: root
    required property int readyMs

    readonly property var dev: UPower.displayDevice
    readonly property bool ready: dev !== null && dev.ready
    onReadyChanged: if (ready) deadline.stop()

    Deadline {
        id: deadline
        ms: root.readyMs
        Component.onCompleted: arm()
    }

    // Charge limit (Stage 3b): the kernel's charge_control_end_threshold for the laptop
    // battery, if the driver has one (BAT0 on the Inspiron: 90). Read once; it is firmware
    // configuration, changed rarely and not by the shell. null when absent.
    readonly property var laptop: Array.from(UPower.devices.values).find(d => d.isLaptopBattery) ?? null
    property var chargeLimit: null
    FileView {
        path: root.laptop && root.laptop.nativePath ? `/sys/class/power_supply/${root.laptop.nativePath}/charge_control_end_threshold` : ""
        printErrors: false   // a missing file is normal (no driver support)
        onLoaded: { const v = parseInt(text()); root.chargeLimit = v > 0 && v <= 100 ? v : null; }
        onLoadFailed: root.chargeLimit = null
    }

    readonly property var value: {
        if (ready) {
            return Object.assign({ status: "ready", chargeLimit }, N.normalizeBattery({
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
