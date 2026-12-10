pragma ComponentBehavior: Bound

import QtQuick
import Quickshell
import Quickshell.Io
import "presentation/common"

// IPC endpoint (`qs ipc ... call shellf <fn>`) separated from top-level shell.qml wiring.
// Wrapped in a Scope so `rootShell` is not declared on IpcHandler itself (Quickshell 0.3.2
// introspects every property on IpcHandler as an IPC member and warns on QVariant).
Scope {
    id: root
    required property var rootShell

    IpcHandler {
        target: "shellf"

        function dump(): string {
            const s = root.rootShell;
            const c = s.contracts;
            const sv = s.services;
            return JSON.stringify({
                compositor: sv.compositor.kind,
                compositorReason: sv.compositor.reason,
                compositorCapabilities: sv.compositor.capabilities,
                screens: Array.from(Quickshell.screens).map(sc => sc.name),
                edge: s.cfg.bar.edge,
                thickness: s.cfg.bar.thickness,
                clock: c.clock.snapshot(),
                battery: c.battery.snapshot(),
                network: c.network.snapshot(),
                config: c.config.snapshot(),
                tray: c.tray.snapshot(),
                volume: c.volume.snapshot(),
                brightness: c.brightness.snapshot(),
                power: c.power.snapshot(),
                theme: c.theme.snapshot(),
                microphone: c.microphone.snapshot(),
                bluetooth: c.bluetooth.snapshot(),
                storage: c.storage.snapshot(),
                taskbar: c.taskbar.snapshot(),
                layout: c.layout.snapshot(),
                wallpaper: c.wallpaper.snapshot(),
                notifications: c.notifications.snapshot(),
                polkit: c.polkit.snapshot(),
                lock: c.lock.snapshot(),
                dryRun: s.dryRun,
                tokens: {
                    ok: s.tokenLoader.ok,
                    fallback: s.tokenLoader.fallbackActive,
                    scheme: sv.theme.scheme,
                    notices: s.tokenLoader.notices,
                    error: s.tokenLoader.error,
                },
                bar: {
                    thickness: s.barPresentation.thickness,
                    compact: s.barPresentation.compact,
                    expanded: s.barPresentation.expandedThickness,
                    compactThickness: s.barPresentation.compactThickness,
                    ground: s.barPresentation.ground,
                },
                regions: s.bars.instances.map(i => ({ output: i.modelData.name, regions: i.bar.regionInfo(), tiles: i.bar.tileInfo() })),
                lockView: s.lockScreen.snapshot(),
                windows: {
                    polkit: s.polkitDialog.snapshot(),
                    storageUnlock: s.storageUnlock.snapshot(),
                    networkJoin: s.networkJoin.snapshot(),
                    notificationPopups: s.notificationPopups.snapshot(),
                },
                cheatsheet: s.cheatsheetWindow.snapshot(),
                codex: s.codexWindow.snapshot(),
                invokeFlash: s.invokeFlash.snapshot(),
                transitions: s.hooks.log,
                frames: FrameMeter.enabled ? FrameMeter.frames : null,
                frameTimes: FrameMeter.enabled ? FrameMeter.recent : null,
                workspaces: s.bars.instances.map(i => Object.assign({ output: i.modelData.name }, i.workspace.snapshot())),
                popovers: s.bars.instances.map(i => Object.assign({ output: i.modelData.name, open: i.bar.popoverName, notice: i.bar.expNotice, wide: i.bar.wide, width: i.bar.width }, i.bar.popoverInfo())),
            });
        }

        function invoke(component: string, action: string, arg: string): string {
            const s = root.rootShell;
            const [name, output] = component.split("@");
            if (s.locked && name !== "lock") return "refused";
            const ws = name === "workspace" ? s.barFor(output ?? "") : null;
            const c = ws ? ws.workspace : (Object.prototype.hasOwnProperty.call(s.contracts.invokeMap, name) ? s.contracts.invokeMap[name] : null);
            if (!c) return "refused";
            let a;
            try { a = JSON.parse(arg || "{}"); } catch (e) { return "refused"; }
            if (a !== null && typeof a === "object" && !Array.isArray(a) && action === "menu") {
                const b = s.barFor("");
                if (b) a.window = b.bar;
            }
            return c.invoke(action, a) ? "ok" : "refused";
        }

        function popover(component: string, output: string): string {
            const s = root.rootShell;
            const b = s.barFor(output);
            if (!b) return "refused";
            if (b.bar.popoverName === component) { b.bar.closePopover(); return "closed"; }
            if (s.dialogUp || s.locked) return "refused";
            s.closeOverlays("popover");
            return b.bar.openPopover(component) ? "open" : "refused";
        }

        function powerMenu(): string { return popover("power", ""); }

        function key(component: string, which: string): string {
            const m = { volume: root.rootShell.contracts.volume, microphone: root.rootShell.contracts.microphone, brightness: root.rootShell.contracts.brightness };
            const c = Object.prototype.hasOwnProperty.call(m, component) ? m[component] : null;
            if (!c) return "refused";
            const a = c.actions.find((x) => x.enabled && (x.role === which || x.id === which));
            if (!a) return "refused";
            return c.invoke(a.id, a.arg ?? {}) ? "ok" : "refused";
        }

        function cheatsheet(): string {
            const s = root.rootShell;
            if (s.cheatsheetWindow.open) { s.cheatsheetWindow.open = false; return "closed"; }
            if (s.dialogUp || s.locked) return "refused";
            s.closeOverlays("cheatsheet");
            s.cheatsheetWindow.open = true;
            return "open";
        }

        function codex(chapter: string): string {
            const s = root.rootShell;
            const ch = chapter || "";
            if (s.codexWindow.open && (ch === "" || s.codexWindow.chapter === ch)) {
                s.codexWindow.open = false;
                return "closed";
            }
            if (s.dialogUp || s.locked) return "refused";
            s.closeOverlays("codex");
            if (ch !== "") s.codexWindow.chapter = ch;
            s.codexWindow.open = true;
            return "open";
        }

        function invokeFlash(): string {
            const s = root.rootShell;
            if (s.locked) return "refused";
            s.invokeFlash.trigger(null);
            return "ok";
        }
        // box: "x y width height radius surfaceWidth surfaceHeight" (InvokeFlashWindow.qml)
        function invokeFlashAt(box: string): string {
            const s = root.rootShell;
            if (s.locked) return "refused";
            const b = s.invokeFlash.parse(box);
            if (!b) return "refused: want \"x y width height radius surfaceWidth surfaceHeight\"";
            s.invokeFlash.trigger(b);
            return "ok";
        }

        function lock(): string { return root.rootShell.services.lock.lock(); }

        function lockCheck(): string {
            const lm = root.rootShell.services.lock;
            if (lm.lockState !== "unlocked") return "locked";
            return lm.pamReady ? "ready" : lm.pamProblem;
        }

        function bar(how: string): string {
            const s = root.rootShell;
            const bp = s.barPresentation;
            if (how === "focus") {
                if (s.dialogUp || s.locked) return "refused";
                const b = s.barFor("");
                if (!b) return "refused";
                s.closeOverlays("barSwitch", b.bar);
                return b.bar.toggleBarFocus() ? "focused" : "unfocused";
            }
            if (how === "compact") bp.compact = true;
            else if (how === "expand") bp.compact = false;
            else if (how === "toggle") bp.compact = !bp.compact;
            else return "refused: use compact, expand, toggle or focus";
            return bp.compact ? "compact" : "expanded";
        }

        function theme(how: string): string {
            const tc = root.rootShell.contracts.theme;
            const tm = root.rootShell.services.theme;
            if (how === "toggle") return tc.invoke("toggle", {}) ? tm.scheme : "refused";
            if (how === "light" || how === "dark") return tc.invoke("set", { scheme: how }) ? tm.scheme : "refused";
            if (how === "sync") return tm.resync() ? tm.scheme : "refused";
            return "refused: use toggle, light, dark or sync";
        }

        function quit(): string {
            if (root.rootShell.locked) return "refused";
            Qt.callLater(Qt.quit);
            return "ok";
        }
    }
}
