pragma ComponentBehavior: Bound

import QtQuick
import Quickshell
import Quickshell.Wayland

// Open windows via wlr-foreign-toplevel-management (Quickshell's ToplevelManager).
// Event-driven: zero timers, zero polling.
Scope {
    id: root
    property string compositorKind: ""

    readonly property var live: Array.from(ToplevelManager.toplevels.values)
    readonly property var _ids: ({ n: 1, map: new Map() })
    onLiveChanged: {
        const keep = new Set(live);
        for (const k of Array.from(_ids.map.keys())) {
            if (!keep.has(k)) _ids.map.delete(k);
        }
    }
    function keyFor(t) {
        let k = _ids.map.get(t);
        if (k === undefined) {
            const base = (t.appId || "win").toLowerCase();
            k = `${base}#${_ids.n++}`;
            _ids.map.set(t, k);
        }
        return k;
    }
    readonly property var keyed: live.map(t => ({ key: keyFor(t), toplevel: t }))

    function iconFor(appId) {
        if (!appId) return "";
        if (Quickshell.hasThemeIcon(appId)) return Quickshell.iconPath(appId, true);
        const lower = appId.toLowerCase();
        if (lower !== appId && Quickshell.hasThemeIcon(lower)) return Quickshell.iconPath(lower, true);
        const entry = DesktopEntries.heuristicLookup(appId);
        if (entry && entry.icon) return Quickshell.iconPath(entry.icon, true);
        return "";
    }

    readonly property var value: ({
        status: "ready",
        items: keyed.map(k => ({
            key: k.key,
            appId: k.toplevel.appId ?? "",
            title: k.toplevel.title ?? "",
            activated: !!k.toplevel.activated,
            minimized: !!k.toplevel.minimized,
            maximized: !!k.toplevel.maximized,
            fullscreen: !!k.toplevel.fullscreen,
            icon: iconFor(k.toplevel.appId ?? ""),
            screens: Array.from(k.toplevel.screens ?? []).map(s => s.name),
        })),
    })

    function captureSourceFor(key) {
        if (compositorKind !== "hyprland") return null;
        const k = keyed.find(x => x.key === key);
        return k ? k.toplevel : null;
    }

    function act(key, id) {
        const k = keyed.find(x => x.key === key);
        if (!k) return `no taskbar item ${key}`;
        if (id === "activate") {
            if (k.toplevel.minimized) k.toplevel.minimized = false;
            k.toplevel.activate();
            return "";
        }
        if (id === "close") {
            k.toplevel.close();
            return "";
        }
        return `unknown taskbar action ${id}`;
    }
}
