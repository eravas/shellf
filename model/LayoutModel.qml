pragma ComponentBehavior: Bound

import QtQuick
import Quickshell
import Quickshell.Hyprland
import "lib"
import "normalize.mjs" as N

// Compositor tiling layout switcher:
// - Hyprland: affects the current active workspace (reads `hyprctl -j activeworkspace`,
//   falling back to `general:layout`; sets per-workspace rule via `hl.workspace_rule` in Lua
//   mode or `hyprctl keyword workspace` in legacy mode, verified by reading back).
// - MangoWC: affects the active layout mode (`mmsg get layouts` + `mmsg get all-monitors` +
//   `mmsg watch all-monitors`; sets via `mmsg dispatch setlayout,<name>`).
// Other compositors: `unavailable`. With dryRun a set is recorded only.
Scope {
    id: root
    required property string kind    // compositor kind
    required property int processMs
    required property bool dryRun

    readonly property bool isHypr: kind === "hyprland"
    readonly property bool isMango: kind === "ext-workspace" && (Quickshell.env("MANGO_INSTANCE_SIGNATURE") || "") !== ""

    property var reading: ({ status: "loading" })
    property string lastError: ""
    property var last: null
    property var mangoSymbols: ({})

    readonly property var value: {
        if (kind === "") return { status: "loading" };
        if (!isHypr && !isMango) return { status: "unavailable", error: "layout switching requires Hyprland or MangoWC" };
        return Object.assign({}, reading, { lastError, last });
    }

    onIsHyprChanged: if (isHypr) read()
    onIsMangoChanged: if (isMango) { readLayouts(); read(); }
    Component.onCompleted: {
        if (isHypr) read();
        else if (isMango) { readLayouts(); read(); }
    }

    property bool readAgain: false
    property string pendingExpect: ""

    function readLayouts() {
        if (!isMango || layoutsCmd.busy) return;
        layoutsCmd.run(["mmsg", "get", "layouts"], r => {
            if (r.code === 0 && !r.timedOut) {
                const map = N.parseMangoLayouts(r.out);
                if (map) root.mangoSymbols = map;
            }
        });
    }

    function finishRead(expect, nextStatus) {
        root.reading = nextStatus;
        if (expect && nextStatus.status === "ready" && nextStatus.layout !== expect && !root.lastError) {
            root.lastError = `layout is still ${nextStatus.layout} after asking for ${expect}`;
        }
        if (root.readAgain) {
            const nextExpect = root.pendingExpect;
            root.readAgain = false;
            root.pendingExpect = "";
            root.read(nextExpect || undefined);
        }
    }

    function read(expect) {
        if (!isHypr && !isMango) return;
        if (cmd.busy) {
            readAgain = true;
            if (expect) pendingExpect = expect;
            return;
        }
        if (isMango) {
            cmd.run(["mmsg", "get", "all-monitors"], r => {
                const l = r.code === 0 && !r.timedOut ? N.parseMangoLayout(r.out, root.mangoSymbols) : null;
                finishRead(expect, l ? { status: "ready", backend: "mango", layout: l }
                    : { status: "error", error: r.timedOut ? `mmsg: no answer within ${cmd.ms} ms` : `mmsg get all-monitors: ${r.err || r.out.trim() || "exit " + r.code}` });
            });
            return;
        }
        cmd.run(["hyprctl", "-j", "activeworkspace"], r => {
            const ws = r.code === 0 && !r.timedOut ? N.parseHyprActiveWorkspace(r.out) : null;
            if (ws && ws.layout) {
                finishRead(expect, { status: "ready", backend: "hyprland", layout: ws.layout, workspaceId: ws.id, workspaceName: ws.name });
                return;
            }
            if (ws) {
                cmd.run(["hyprctl", "-j", "getoption", "general:layout"], r2 => {
                    const l = r2.code === 0 && !r2.timedOut ? N.parseHyprLayout(r2.out) : null;
                    finishRead(expect, l ? { status: "ready", backend: "hyprland", layout: l, workspaceId: ws.id, workspaceName: ws.name }
                        : { status: "error", error: r2.timedOut ? `hyprctl: no answer within ${cmd.ms} ms` : `hyprctl getoption: ${r2.err || r2.out.trim() || "exit " + r2.code}` });
                });
                return;
            }
            finishRead(expect, { status: "error", error: r.timedOut ? `hyprctl: no answer within ${cmd.ms} ms` : `hyprctl activeworkspace: ${r.err || r.out.trim() || "exit " + r.code}` });
        });
    }

    function act(id, arg) {
        lastError = "";
        if (id !== "setLayout") return `unknown layout action ${id}`;
        if (!isHypr && !isMango) return "layout switching requires Hyprland or MangoWC";
        last = { action: id, layout: arg.layout, dryRun };
        if (dryRun) {
            console.info(`shellf layout: dry run, not setting ${arg.layout}`);
            return "";
        }
        if (isMango) {
            if (set.busy) return "mmsg is busy";
            set.run(["mmsg", "dispatch", `setlayout,${arg.layout}`], r => {
                if (r.code !== 0 || r.timedOut) root.lastError = r.timedOut ? `mmsg dispatch: no answer within ${set.ms} ms` : `mmsg dispatch: ${r.err || r.out.trim() || "exit " + r.code}`;
                root.read(arg.layout);
            });
            return "";
        }
        if (set.busy) return "hyprctl is busy";
        let argv;
        if (Hyprland.usingLua) {
            const lua = `local w = hl.get_active_special_workspace() or hl.get_active_workspace(); if w then local sel = (w.addressable_name and w.addressable_name ~= "" and w.addressable_name) or ((w.id and w.id > 0) and tostring(w.id) or ("name:" .. tostring(w.name))); hl.workspace_rule({ workspace = sel, layout = "${arg.layout}" }) end`;
            argv = ["hyprctl", "eval", lua];
        } else {
            const wsSel = Number.isInteger(reading.workspaceId) && reading.workspaceId > 0
                ? String(reading.workspaceId)
                : (reading.workspaceName ? `name:${reading.workspaceName}` : "");
            argv = wsSel !== ""
                ? ["hyprctl", "keyword", "workspace", `${wsSel}, layout:${arg.layout}`]
                : ["hyprctl", "keyword", "general:layout", arg.layout];
        }
        set.run(argv, r => {
            if (r.code !== 0 || r.timedOut) root.lastError = r.timedOut ? `hyprctl: no answer within ${set.ms} ms` : `hyprctl: ${r.err || r.out.trim() || "exit " + r.code}`;
            root.read(arg.layout);
        });
        return "";
    }

    Command { id: cmd; ms: root.processMs }
    Command { id: set; ms: root.processMs }
    Command { id: layoutsCmd; ms: root.processMs }

    Monitor {
        id: mangoMon
        enabled: root.isMango
        argv: ["mmsg", "watch", "all-monitors"]
        label: "mmsg"
        onLine: (text) => {
            const l = N.parseMangoLayout(text, root.mangoSymbols);
            if (!l) return;
            if (root.reading.status !== "ready" || root.reading.layout !== l || root.reading.backend !== "mango") {
                root.reading = { status: "ready", backend: "mango", layout: l };
            }
        }
    }

    LazyLoader {
        active: root.isHypr
        Scope {
            Connections {
                target: Hyprland
                function onRawEvent(event) {
                    if (["configreloaded", "workspace", "workspacev2", "focusedmon", "focusedmonv2", "activespecial", "activespecialv2"].includes(event.name)) {
                        root.read();
                    }
                }
            }
        }
    }
}
