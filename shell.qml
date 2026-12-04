//@ pragma UseQApplication
//@ pragma IconTheme Adwaita
// ^ The plain skin's icons are freedesktop symbolic names resolved through this theme.
//   Quickshell reads it at launch only, and this pragma overrides QS_ICON_THEME (launch.cpp,
//   0.3.2), so it can't live in skin data or config. Adwaita: installed and complete.
// ^ Quickshell needs QApplication to show platform menus (tray item menus); without it,
//   display() logs "Cannot display PlatformMenuEntry" and nothing opens.
pragma ComponentBehavior: Bound

import QtQuick
import Quickshell
import Quickshell.Io
import "config"
import "model"
import "model/compositor"
import "contract"
import "presentation"
import "presentation/plain"

// Wiring only: config → models → contracts → one bar per screen.
ShellRoot {
    id: shell

    Config { id: config }
    readonly property var cfg: config.values
    // Session actions and power-profile changes only log while this is on. The test
    // harness sets SHELLF_DRY_RUN=1 for every instance; the config can turn it on too.
    readonly property bool dryRun: Quickshell.env("SHELLF_DRY_RUN") === "1" || cfg.dryRun

    // The plain skin's data (presentation-side; no service behind it).
    Skin { id: plainSkin; scheme: shell.cfg.appearance.scheme }

    ClockModel { id: clockModel }
    BatteryModel { id: batteryModel; readyMs: shell.cfg.deadlines.serviceReadyMs }
    NetworkModel {
        id: networkModel
        readyMs: shell.cfg.deadlines.serviceReadyMs
        dryRun: shell.dryRun
        terminal: shell.cfg.apps.terminal
    }
    BluetoothModel {
        id: bluetoothModel
        readyMs: shell.cfg.deadlines.serviceReadyMs
        processMs: shell.cfg.deadlines.processMs
        dryRun: shell.dryRun
        terminal: shell.cfg.apps.terminal
    }
    StorageModel { id: storageModel; processMs: shell.cfg.deadlines.processMs; automount: shell.cfg.storage.automount }
    LauncherModel {
        id: launcherModel
        processMs: shell.cfg.deadlines.processMs
        terminal: shell.cfg.apps.terminal
        externalArgv: shell.cfg.apps.launcher
    }
    LayoutModel {
        id: layoutModel
        kind: compositor.kind
        processMs: shell.cfg.deadlines.processMs
        dryRun: shell.dryRun
    }
    Compositor {
        id: compositor
        mode: shell.cfg.compositor
        readyMs: shell.cfg.deadlines.serviceReadyMs
        processMs: shell.cfg.deadlines.processMs
        names: shell.cfg.workspaces.names
    }

    AudioModel {
        id: audioModel
        readyMs: shell.cfg.deadlines.serviceReadyMs
        processMs: shell.cfg.deadlines.processMs
    }
    AudioModel {
        id: micModel
        source: true
        readyMs: shell.cfg.deadlines.serviceReadyMs
        processMs: shell.cfg.deadlines.processMs
    }
    BrightnessModel { id: brightnessModel; processMs: shell.cfg.deadlines.processMs }
    ProfileModel { id: profileModel; processMs: shell.cfg.deadlines.processMs; dryRun: shell.dryRun }
    PowerModel {
        id: powerModel
        processMs: shell.cfg.deadlines.processMs
        confirmMs: shell.cfg.power.confirmMs
        dryRun: shell.dryRun
    }

    ClockContract { id: clockC; input: clockModel.value; cfg: shell.cfg.clock }
    BatteryContract {
        id: batteryC
        input: batteryModel.value
        cfg: shell.cfg.battery
        profile: profileModel.value
        handler: profileModel
    }
    VolumeContract { id: volumeC; input: audioModel.value; cfg: shell.cfg.volume; handler: audioModel }
    BrightnessContract { id: brightnessC; input: brightnessModel.value; cfg: shell.cfg.brightness; handler: brightnessModel }
    PowerContract { id: powerC; input: powerModel.value; handler: powerModel }
    NetworkContract { id: networkC; input: networkModel.value; handler: networkModel }
    BluetoothContract { id: bluetoothC; input: bluetoothModel.value; handler: bluetoothModel }
    StorageContract { id: storageC; input: storageModel.value; handler: storageModel }
    LauncherContract { id: launcherC; input: launcherModel.value; handler: launcherModel }
    LayoutContract { id: layoutC; input: layoutModel.value; cfg: shell.cfg.layout; handler: layoutModel }
    VolumeContract { id: micC; name: "microphone"; input: micModel.value; cfg: shell.cfg.volume; handler: micModel }
    ConfigContract { id: configC; input: config.status }
    TrayModel {
        id: trayModel
        readyMs: shell.cfg.deadlines.serviceReadyMs
        processMs: shell.cfg.deadlines.processMs
    }
    TrayContract { id: trayC; input: trayModel.value; handler: trayModel }

    // Stage 5: the session services the shell owns. SHELLF_POLKIT=off / SHELLF_NOTIFICATIONS=off
    // turn them off whatever the config says: the test harness and dev instances next to the
    // live shell use that, so they never compete for the session's agent or bus name.
    // Both wait for the config to be read (config.ready): until then `cfg` is the defaults,
    // and Quickshell's notification server, once created, lives as long as the process and
    // takes the bus name whenever it is free, so `notifications.enabled: false` would not
    // keep it off (seen live after notify-undo's restart).
    PolkitModel {
        id: polkitModel
        enabled: config.ready && shell.cfg.polkit.enabled && Quickshell.env("SHELLF_POLKIT") !== "off"
        readyMs: shell.cfg.deadlines.serviceReadyMs
        timeoutMs: shell.cfg.polkit.timeoutMs
    }
    PolkitContract { id: polkitC; input: polkitModel.value; handler: polkitModel }
    NotificationModel {
        id: notificationModel
        enabled: config.ready && shell.cfg.notifications.enabled && Quickshell.env("SHELLF_NOTIFICATIONS") !== "off"
        dndDefault: shell.cfg.notifications.dnd
        timeoutMs: shell.cfg.notifications.timeoutMs
        historyMax: shell.cfg.notifications.historyMax
        popupsMax: shell.cfg.notifications.popupsMax
        savedMax: shell.cfg.notifications.savedMax
        savedDays: shell.cfg.notifications.savedDays
        stateDir: Quickshell.env("SHELLF_STATE_DIR") || `${Quickshell.env("XDG_STATE_HOME") || Quickshell.env("HOME") + "/.local/state"}/shellf`
        processMs: shell.cfg.deadlines.processMs
    }
    NotificationsContract { id: notificationsC; input: notificationModel.value; cfg: shell.cfg.notifications; handler: notificationModel }

    // Stage 8: the session lock. Not gated on the config: a shellf that restarts while the
    // session is locked must take the lock back at once (its marker), with defaults if need be.
    LockModel {
        id: lockModel
        processMs: shell.cfg.deadlines.processMs
        compositorKind: compositor.kind
        fallbackArgv: shell.cfg.lock.fallback
    }
    LockContract { id: lockC; input: lockModel.value; handler: lockModel }
    LockScreen {
        contract: lockC
        clock: clockC
        modes: shell.cfg.presentation
        skin: plainSkin
        focusName: compositor.value.focusedOutput || ""
    }
    readonly property bool locked: lockC.detail.wantLocked
    // Locking closes everything that holds the keyboard (popovers, the launcher).
    onLockedChanged: {
        if (!locked) return;
        for (const i of bars.instances) i.bar.closePopover();
        if (launcherC.state === "open") launcherC.invoke("close", {});
    }

    // The screen for the polkit dialog and notification popups: the focused output's bar
    // (Hyprland reports focus), else the first.
    readonly property var focusScreen: {
        const want = compositor.value.focusedOutput || "";
        const b = bars.instances.find(i => i.modelData.name === want) ?? bars.instances[0] ?? null;
        return b ? b.modelData : null;
    }
    PolkitDialog {
        contract: polkitC
        modes: shell.cfg.presentation
        skin: plainSkin
        screen: shell.focusScreen
    }
    NotificationPopups {
        contract: notificationsC
        modes: shell.cfg.presentation
        skin: plainSkin
        edge: shell.cfg.bar.edge
        screen: shell.focusScreen
        // Never while locked (the compositor hides them anyway; nothing of them on the lock screen).
        suppressed: shell.locked || bars.instances.some(i => i.bar.popoverName === "notifications")
    }
    StorageUnlock {
        contract: storageC
        modes: shell.cfg.presentation
        skin: plainSkin
        screen: shell.focusScreen
    }
    LauncherWindow {
        contract: launcherC
        modes: shell.cfg.presentation
        skin: plainSkin
        screen: shell.focusScreen
    }
    // The dialog, the launcher and a popover each take the keyboard (exclusive): only one
    // is open at a time. Polkit wins over both; the launcher closes popovers.
    Connections {
        target: polkitC
        function onStateChanged() {
            if (!["waiting", "prompt", "retry", "checking"].includes(polkitC.state)) return;
            for (const i of bars.instances) i.bar.closePopover();
            if (launcherC.state === "open") launcherC.invoke("close", {});
        }
    }
    Connections {
        target: launcherC
        function onStateChanged() {
            if (launcherC.state === "open")
                for (const i of bars.instances) i.bar.closePopover();
        }
    }

    Variants {
        id: bars
        // Wait for the config, so a bar never starts on the wrong edge.
        model: config.ready ? Quickshell.screens : []

        Scope {
            id: perScreen
            required property var modelData
            readonly property alias workspace: workspaceC
            readonly property alias bar: barWin

            WorkspaceContract {
                id: workspaceC
                input: compositor.value
                cfg: shell.cfg.workspaces
                output: perScreen.modelData.name
                target: compositor
            }

            Bar {
                id: barWin
                screen: perScreen.modelData
                edge: shell.cfg.bar.edge
                thickness: shell.cfg.bar.thickness
                modes: shell.cfg.presentation
                skin: plainSkin
                popoverPlacementOverride: Quickshell.env("SHELLF_TEST_POPOVER_PLACEMENT") ?? ""
                contracts: [clockC, notificationsC, launcherC, workspaceC, layoutC, volumeC, micC, brightnessC, batteryC,
                    networkC, bluetoothC, storageC, powerC, trayC, polkitC, configC]
            }
        }
    }

    // The per-screen scope for `output`; "" = the focused output if the compositor reports
    // one (Hyprland), else the first bar.
    function barFor(output) {
        const want = output || compositor.value.focusedOutput || "";
        return bars.instances.find(i => i.modelData.name === want) ?? bars.instances[0] ?? null;
    }

    // Introspection for the test harness and for debugging:
    //   qs ipc --pid <pid> call shellf dump
    IpcHandler {
        target: "shellf"

        function dump(): string {
            return JSON.stringify({
                compositor: compositor.kind,
                compositorReason: compositor.reason,
                screens: Array.from(Quickshell.screens).map(s => s.name),
                edge: shell.cfg.bar.edge,
                thickness: shell.cfg.bar.thickness,
                clock: clockC.snapshot(),
                battery: batteryC.snapshot(),
                network: networkC.snapshot(),
                config: configC.snapshot(),
                tray: trayC.snapshot(),
                volume: volumeC.snapshot(),
                brightness: brightnessC.snapshot(),
                power: powerC.snapshot(),
                microphone: micC.snapshot(),
                bluetooth: bluetoothC.snapshot(),
                storage: storageC.snapshot(),
                launcher: launcherC.snapshot(),
                layout: layoutC.snapshot(),
                notifications: notificationsC.snapshot(),
                polkit: polkitC.snapshot(),
                lock: lockC.snapshot(),
                dryRun: shell.dryRun,
                skin: { ok: plainSkin.ok, scheme: shell.cfg.appearance.scheme, error: plainSkin.error },
                presentation: shell.cfg.presentation,
                workspaces: bars.instances.map(i => Object.assign({ output: i.modelData.name }, i.workspace.snapshot())),
                popovers: bars.instances.map(i => Object.assign({ output: i.modelData.name, open: i.bar.popoverName }, i.bar.popoverInfo())),
            });
        }

        // Run a contract action, as a click would: `call shellf invoke tray activate '{"key":"x#1"}'`.
        // A per-bar contract is named with its output: `workspace@HEADLESS-1` (bare `workspace`
        // means the focused or first bar). A tray `menu` opens on the first bar's window.
        // Returns "ok" or "refused".
        function invoke(component: string, action: string, arg: string): string {
            const [name, output] = component.split("@");
            const ws = name === "workspace" ? shell.barFor(output ?? "") : null;
            const c = ws ? ws.workspace
                : { tray: trayC, volume: volumeC, brightness: brightnessC, battery: batteryC, power: powerC,
                    microphone: micC, network: networkC, bluetooth: bluetoothC, storage: storageC,
                    launcher: launcherC, layout: layoutC, notifications: notificationsC, polkit: polkitC, lock: lockC }[name];
            if (!c) return "refused";
            let a;
            try { a = JSON.parse(arg || "{}"); } catch (e) { return "refused"; }
            if (action === "menu" && bars.instances.length > 0) a.window = bars.instances[0].bar;
            return c.invoke(action, a) ? "ok" : "refused";
        }

        // Toggle a component's popover, for a compositor key bind (keyboard first):
        //   qs ipc -p ~/.local/share/shellf-live call shellf popover volume ""
        // The notification history is `popover notifications` (SUPER+N).
        // Returns "open", "closed" or "refused" (no such component on that bar).
        function popover(component: string, output: string): string {
            const b = shell.barFor(output);
            if (!b) return "refused";
            if (b.bar.popoverName === component) { b.bar.closePopover(); return "closed"; }
            if (launcherC.state === "open") launcherC.invoke("close", {});
            return b.bar.openPopover(component) ? "open" : "refused";
        }

        // Toggle the launcher, for the compositor key bind (SUPER+SPACE):
        //   qs ipc -p ~/.local/share/shellf-live call shellf launcher
        // It opens on the focused output. Returns "open", "closed" or "refused" (still
        // loading, or a polkit prompt is up).
        function launcher(): string {
            if (launcherC.state === "open") return launcherC.invoke("close", {}) ? "closed" : "refused";
            if (["waiting", "prompt", "retry", "checking"].includes(polkitC.state)) return "refused";
            return launcherC.invoke("open", {}) ? "open" : "refused";
        }

        // Lock the session (hypridle's lock_cmd, through `loginctl lock-session`):
        //   qs ipc -p ~/.local/share/shellf-live call shellf lock
        // "locking" | "already" (a lock is up or coming: nothing more is done) |
        // "refused: <why>" (the caller should run its fallback locker).
        function lock(): string { return lockModel.lock(); }
        // For the handover: "ready" if shellf could lock now, else why not.
        function lockCheck(): string {
            if (lockModel.lockState !== "unlocked") return "locked";
            return lockModel.pamReady ? "ready" : lockModel.pamProblem;
        }

        // Clean exit for the harness (Qt.quit works once startup has finished).
        function quit(): void { Qt.quit(); }
    }
}
