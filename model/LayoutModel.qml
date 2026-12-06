pragma ComponentBehavior: Bound

import QtQuick
import Quickshell
import Quickshell.Hyprland
import "lib"
import "normalize.mjs" as N

// Hyprland's tiling layout (general:layout). Read with `hyprctl -j getoption` (bounded):
// at start, after each set, and on Hyprland's `configreloaded` event (a reload puts the
// configured layout back). Set with `hyprctl eval 'hl.config(...)'`, the Lua-config way
// Illuminated used on this machine; a set is checked by reading back, not by hyprctl's
// output. Other compositors: unavailable (MangoWC has layouts too, but isn't installed
// here to check). With dryRun a set is recorded only.
Scope {
    id: root
    required property string kind    // compositor kind
    required property int processMs
    required property bool dryRun

    property var reading: ({ status: "loading" })
    property string lastError: ""
    property var last: null

    readonly property var value: {
        if (kind === "") return { status: "loading" };
        if (kind !== "hyprland") return { status: "unavailable", error: "layout switching is Hyprland-only for now" };
        return Object.assign({}, reading, { lastError, last });
    }

    onKindChanged: if (kind === "hyprland") read()
    Component.onCompleted: if (kind === "hyprland") read()

    property bool readAgain: false
    property string pendingExpect: ""
    function read(expect) {
        if (cmd.busy) {
            readAgain = true;
            if (expect) pendingExpect = expect;
            return;
        }
        cmd.run(["hyprctl", "-j", "getoption", "general:layout"], r => {
            const l = r.code === 0 && !r.timedOut ? N.parseHyprLayout(r.out) : null;
            root.reading = l ? { status: "ready", layout: l }
                : { status: "error", error: r.timedOut ? `hyprctl: no answer within ${cmd.ms} ms` : `hyprctl getoption: ${r.err || r.out.trim() || "exit " + r.code}` };
            if (expect && l && l !== expect && !root.lastError) root.lastError = `layout is still ${l} after asking for ${expect}`;
            if (root.readAgain) {
                const nextExpect = root.pendingExpect;
                root.readAgain = false;
                root.pendingExpect = "";
                root.read(nextExpect || undefined);
            }
        });
    }

    function act(id, arg) {
        lastError = "";
        if (id !== "setLayout") return `unknown layout action ${id}`;
        last = { action: id, layout: arg.layout, dryRun };
        if (dryRun) {
            console.info(`shellf layout: dry run, not setting ${arg.layout}`);
            return "";
        }
        if (set.busy) return "hyprctl is busy";
        set.run(["hyprctl", "eval", `hl.config({ general = { layout = "${arg.layout}" } })`], r => {
            if (r.code !== 0 || r.timedOut) root.lastError = r.timedOut ? `hyprctl eval: no answer within ${set.ms} ms` : `hyprctl eval: ${r.err || r.out.trim() || "exit " + r.code}`;
            root.read(arg.layout);
        });
        return "";
    }

    Command {
        id: cmd
        ms: root.processMs
    }
    Command {
        id: set
        ms: root.processMs
    }
    LazyLoader {
        active: root.kind === "hyprland"
        Scope {
            Connections {
                target: Hyprland
                function onRawEvent(event) { if (event.name === "configreloaded") root.read(); }
            }
        }
    }
}
