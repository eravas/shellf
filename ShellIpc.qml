pragma ComponentBehavior: Bound

import QtQuick
import Quickshell
import Quickshell.Io
import "presentation/common"

// IPC endpoint (`qs ipc ... call shellf <fn>`) separated from top-level shell.qml wiring.
IpcHandler {
    id: ipc
    required property var rootShell
    readonly property var shell: rootShell
    target: "shellf"

    function dump(): string {
        const s = ipc.shell;
        const c = s.contracts;
        const sv = s.services;
        return JSON.stringify({
            compositor: sv.compositor.kind,
            compositorReason: sv.compositor.reason,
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
            launcher: c.launcher.snapshot(),
            layout: c.layout.snapshot(),
            wallpaper: c.wallpaper.snapshot(),
            notifications: c.notifications.snapshot(),
            polkit: c.polkit.snapshot(),
            lock: c.lock.snapshot(),
            dryRun: s.dryRun,
            skin: Object.assign(s.activeSkin.snapshot(), { scheme: sv.theme.scheme }),
            bar: {
                thickness: s.barPresentation.thickness,
                compact: s.barPresentation.compact,
                expanded: s.barPresentation.geometry.expanded,
                compactThickness: s.barPresentation.geometry.compact,
                source: s.barPresentation.geometry.source,
                ground: s.barPresentation.geometry.ground
            },
            regions: s.bars.instances.map(i => ({ output: i.modelData.name, regions: i.bar.regionInfo(), frames: i.bar.frameInfo(), spacer: i.bar.spacerInfo() })),
            backgrounds: s.background.count,
            lockView: s.lockScreen.snapshot(),
            windows: {
                polkit: s.polkitDialog.snapshot(),
                storageUnlock: s.storageUnlock.snapshot(),
                launcher: s.launcherWindow.snapshot(),
                notificationPopups: s.notificationPopups.snapshot()
            },
            cheatsheet: s.cheatsheetWindow.snapshot(),
            transitions: s.hooks.log,
            frames: FrameMeter.enabled ? FrameMeter.frames : null,
            frameTimes: FrameMeter.enabled ? FrameMeter.recent : null,
            presentation: s.cfg.presentation,
            workspaces: s.bars.instances.map(i => Object.assign({ output: i.modelData.name }, i.workspace.snapshot())),
            popovers: s.bars.instances.map(i => Object.assign({ output: i.modelData.name, open: i.bar.popoverName, notice: i.bar.expNotice, wide: i.bar.wide, width: i.bar.width }, i.bar.popoverInfo())),
        });
    }

    function invoke(component: string, action: string, arg: string): string {
        const s = ipc.shell;
        const [name, output] = component.split("@");
        const ws = name === "workspace" ? s.barFor(output ?? "") : null;
        const c = ws ? ws.workspace : s.contracts.invokeMap[name];
        if (!c) return "refused";
        let a;
        try { a = JSON.parse(arg || "{}"); } catch (e) { return "refused"; }
        if (action === "menu" && s.bars.instances.length > 0) a.window = s.bars.instances[0].bar;
        return c.invoke(action, a) ? "ok" : "refused";
    }

    function popover(component: string, output: string): string {
        const s = ipc.shell;
        const b = s.barFor(output);
        if (!b) return "refused";
        if (b.bar.popoverName === component) { b.bar.closePopover(); return "closed"; }
        s.closeOverlays("popover");
        return b.bar.openPopover(component) ? "open" : "refused";
    }

    function powerMenu(): string { return popover("power", ""); }

    function key(component: string, which: string): string {
        const c = { volume: ipc.shell.contracts.volume, microphone: ipc.shell.contracts.microphone, brightness: ipc.shell.contracts.brightness }[component];
        if (!c) return "refused";
        const a = c.actions.find((x) => x.enabled && (x.role === which || x.id === which));
        if (!a) return "refused";
        return c.invoke(a.id, a.arg ?? {}) ? "ok" : "refused";
    }

    function launcher(): string {
        const s = ipc.shell;
        if (s.contracts.launcher.state === "open") return s.contracts.launcher.invoke("close", {}) ? "closed" : "refused";
        if (s.dialogUp) return "refused";
        return s.contracts.launcher.invoke("open", {}) ? "open" : "refused";
    }

    function cheatsheet(): string {
        const s = ipc.shell;
        if (s.cheatsheetWindow.open) { s.cheatsheetWindow.open = false; return "closed"; }
        if (s.dialogUp || s.locked) return "refused";
        s.closeOverlays("cheatsheet");
        s.cheatsheetWindow.open = true;
        return "open";
    }

    function lock(): string { return ipc.shell.services.lock.lock(); }

    function lockCheck(): string {
        const lm = ipc.shell.services.lock;
        if (lm.lockState !== "unlocked") return "locked";
        return lm.pamReady ? "ready" : lm.pamProblem;
    }

    function bar(how: string): string {
        const bp = ipc.shell.barPresentation;
        if (how === "compact") bp.compact = true;
        else if (how === "expand") bp.compact = false;
        else if (how === "toggle") bp.compact = !bp.compact;
        else return "refused: use compact, expand or toggle";
        return bp.compact ? "compact" : "expanded";
    }

    function theme(how: string): string {
        const tc = ipc.shell.contracts.theme;
        const tm = ipc.shell.services.theme;
        if (how === "toggle") return tc.invoke("toggle", {}) ? tm.scheme : "refused";
        if (how === "light" || how === "dark") return tc.invoke("set", { scheme: how }) ? tm.scheme : "refused";
        return "refused: use toggle, light or dark";
    }

    function quit(): void { Qt.quit(); }
}
