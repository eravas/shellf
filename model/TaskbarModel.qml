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

    readonly property var _iconCache: ({ map: new Map() })
    property bool _usedDesktopEntries: false
    property int _iconEpoch: 0
    Connections {
        target: root._usedDesktopEntries ? DesktopEntries : null
        function onApplicationsChanged() {
            root._iconCache.map.clear();
            root._iconEpoch++;
        }
    }

    function iconFor(appId) {
        if (!appId) return "";
        if (_iconCache.map.has(appId)) return _iconCache.map.get(appId);
        let resolved = "";
        if (Quickshell.hasThemeIcon(appId)) resolved = Quickshell.iconPath(appId, true);
        else {
            const lower = appId.toLowerCase();
            if (lower !== appId && Quickshell.hasThemeIcon(lower)) resolved = Quickshell.iconPath(lower, true);
            else {
                _usedDesktopEntries = true;
                const entry = DesktopEntries.heuristicLookup(appId);
                if (entry && entry.icon) resolved = Quickshell.iconPath(entry.icon, true);
            }
        }
        if (_iconCache.map.size >= 256) _iconCache.map.clear();
        _iconCache.map.set(appId, resolved);
        return resolved;
    }

    readonly property var value: {
        void _iconEpoch;
        return {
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
        };
    }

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
