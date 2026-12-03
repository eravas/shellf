pragma ComponentBehavior: Bound

import QtQuick
import Quickshell
import Quickshell.Services.UPower
import "lib"
import "normalize.mjs" as N

// power-profiles-daemon through Quickshell's PowerProfiles (D-Bus events, no polling).
// PowerProfiles can't say whether the daemon exists: it only logs (powerprofiles.cpp,
// 0.3.2). So one bounded busctl probe goes first, and the singleton is touched only if the
// daemon answered; otherwise the contract says `absent`. With dryRun, setProfile is logged
// and recorded, not applied (tests share the host's system bus).
Scope {
    id: root
    required property int processMs
    required property bool dryRun

    property string probe: "loading" // loading | ok | absent | error
    property string probeError: ""
    property string lastError: ""
    property var lastSet: null        // { profile, dryRun }

    readonly property var pp: loader.item
    readonly property var value: {
        if (probe === "loading") return { status: "loading" };
        if (probe === "absent") return { status: "absent" };
        if (probe === "error") return { status: "error", error: probeError };
        if (!pp) return { status: "loading" };
        return {
            status: "ready",
            profile: N.POWER_PROFILES[pp.profile] ?? "balanced",
            profiles: pp.hasPerformance ? N.POWER_PROFILES : N.POWER_PROFILES.slice(0, 2),
            lastError, lastSet,
        };
    }

    function act(id, arg) {
        const n = N.POWER_PROFILES.indexOf(arg.profile);
        if (id !== "setProfile" || n < 0 || !pp) return `can't set power profile ${arg.profile}`;
        lastSet = { profile: arg.profile, dryRun };
        if (dryRun) {
            console.info(`shellf power: dry run, not setting power profile ${arg.profile}`);
            return "";
        }
        pp.set(n);
        return "";
    }

    Command {
        id: cmd
        ms: root.processMs
        Component.onCompleted: run(["busctl", "--system", `--timeout=${Math.max(1, Math.floor(root.processMs / 2000))}`,
            "get-property", "org.freedesktop.UPower.PowerProfiles", "/org/freedesktop/UPower/PowerProfiles",
            "org.freedesktop.UPower.PowerProfiles", "ActiveProfile"], r => {
            if (r.code === 0) { root.probe = "ok"; return; }
            // Not installed (nothing provides the name): absent. Anything else is an error.
            if (/not provided by any \.service|ServiceUnknown|was not provided/.test(r.err)) { root.probe = "absent"; return; }
            root.probe = "error";
            root.probeError = r.timedOut ? `power-profiles-daemon did not answer within ${root.processMs} ms`
                : `power-profiles-daemon: ${r.err || "busctl exit " + r.code}`;
        })
    }

    LazyLoader {
        id: loader
        active: root.probe === "ok"
        Scope {
            readonly property int profile: PowerProfiles.profile
            readonly property bool hasPerformance: PowerProfiles.hasPerformanceProfile
            function set(n) { PowerProfiles.profile = n; }
        }
    }
}
