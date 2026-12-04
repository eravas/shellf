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
import "presentation/common/skinmanifest.mjs" as SM
import "model/sessionenv.mjs" as SE
import "presentation"
import "presentation/common"

// Wiring only: config → models → contracts → one bar per screen.
ShellRoot {
    id: shell

    Config { id: config }
    readonly property var cfg: config.values
    // Session actions and power-profile changes only log while this is on. The test
    // harness sets SHELLF_DRY_RUN=1 for every instance; the config can turn it on too.
    readonly property bool dryRun: Quickshell.env("SHELLF_DRY_RUN") === "1" || cfg.dryRun

    // The plain skin's data (presentation-side; no service behind it).
    // The active skin (appearance.skin and its fallback chain), once the config has been read.
    SkinHost {
        id: activeSkin
        requested: shell.cfg.appearance.skin
        scheme: shell.cfg.appearance.scheme
        enabled: config.ready
    }
    // The transition hooks skins listen to (presentation state; not a model or a contract).
    Transitions { id: hooks; motion: shell.cfg.appearance.motion }

    // The bar's presentation state, shared by every bar, the background and skins. compact
    // starts from the config's bar.compact and changes over IPC (`bar compact|expand|toggle`);
    // it is not saved. The thickness is the skin's (expanded/compact), else bar.thickness.
    QtObject {
        id: barPresentation
        property bool compact: false
        readonly property var geometry: SM.barGeometry(shell.cfg.bar.thickness, activeSkin.ok ? activeSkin.manifest : null)
        readonly property int thickness: compact ? geometry.compact : geometry.expanded
        readonly property string ground: geometry.ground
        readonly property string edge: shell.cfg.bar.edge
        // In-bar expansion (Stage 10c): the active skin's choice and tokens, and how much
        // moves (config appearance.motion).
        readonly property var expansion: activeSkin.ok && activeSkin.manifest ? activeSkin.manifest.bar : null
        readonly property string motion: shell.cfg.appearance.motion
        onCompactChanged: hooks.compact(compact)
    }
    Connections {
        target: config
        function onReadyChanged() { if (config.ready) barPresentation.compact = shell.cfg.bar.compact; }
    }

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
    // The config contract also says which skin is in use when that isn't the one asked for
    // (each fallback step) and other skin warnings, at level notice.
    // Stage 10e: the session variables apps need (model/sessionenv.mjs). A process's
    // environment is fixed at start, so this is read once; each missing one is logged once
    // and stays a notice on the config contract (state degraded).
    readonly property var sessionEnvNotices: SE.missing(n => Quickshell.env(n))
    Component.onCompleted: { for (const n of sessionEnvNotices) console.warn(`shellf session: ${n.message}`); }
    ConfigContract {
        id: configC
        input: Object.assign({}, config.status, { notices: (config.status.notices ?? []).concat(activeSkin.notices.map(n => ({ key: "appearance.skin", message: n })), shell.sessionEnvNotices) })
    }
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
        id: lockScreen
        contract: lockC
        clock: clockC
        modes: shell.cfg.presentation
        skinHost: activeSkin
        transitions: hooks
        holdMaxMs: shell.cfg.lock.transitionMaxMs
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
        id: polkitDialog
        contract: polkitC
        modes: shell.cfg.presentation
        skinHost: activeSkin
        screen: shell.focusScreen
    }
    // The skin's background surface (only if the active skin provides one).
    BackgroundHost {
        id: background
        skinHost: activeSkin
        barState: barPresentation
        transitions: hooks
    }
    NotificationPopups {
        id: notificationPopups
        contract: notificationsC
        modes: shell.cfg.presentation
        skinHost: activeSkin
        edge: shell.cfg.bar.edge
        screen: shell.focusScreen
        // Never while locked (the compositor hides them anyway; nothing of them on the lock screen).
        suppressed: shell.locked || bars.instances.some(i => i.bar.popoverName === "notifications")
    }
    StorageUnlock {
        id: storageUnlock
        contract: storageC
        modes: shell.cfg.presentation
        skinHost: activeSkin
        screen: shell.focusScreen
    }
    LauncherWindow {
        id: launcherWindow
        contract: launcherC
        modes: shell.cfg.presentation
        skinHost: activeSkin
        screen: shell.focusScreen
    }
    // The dialogs, the launcher and a popover or expanded module each take the keyboard
    // (exclusive): only one is open at a time. A polkit request or a storage prompt wins over
    // both (closes the popover or collapses the module, closes the launcher); the launcher
    // closes popovers and collapses modules, and isn't opened during either dialog.
    readonly property bool dialogUp: polkitDialog.open || storageUnlock.open
    onDialogUpChanged: {
        if (!dialogUp) return;
        for (const i of bars.instances) i.bar.closePopover();
        if (launcherC.state === "open") launcherC.invoke("close", {});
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
        model: config.ready && activeSkin.resolved ? Quickshell.screens : []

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
            // The workspace hook: this output's slot, as it changes.
            Connections {
                target: workspaceC
                // workspaceC.output, not modelData.name: when an output goes away its contract
                // changes while the screen object is already dangling.
                function onDetailChanged() { hooks.workspace(workspaceC.output, workspaceC.detail.slot ?? null, workspaceC.detail.slotCount ?? 0); }
            }
            Component.onCompleted: hooks.workspace(workspaceC.output, workspaceC.detail.slot ?? null, workspaceC.detail.slotCount ?? 0)

            Bar {
                id: barWin
                screen: perScreen.modelData
                edge: shell.cfg.bar.edge
                barState: barPresentation
                modes: shell.cfg.presentation
                skinHost: activeSkin
                transitions: hooks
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
                skin: Object.assign(activeSkin.snapshot(), { scheme: shell.cfg.appearance.scheme }),
                bar: { thickness: barPresentation.thickness, compact: barPresentation.compact, expanded: barPresentation.geometry.expanded,
                    compactThickness: barPresentation.geometry.compact, source: barPresentation.geometry.source, ground: barPresentation.geometry.ground },
                regions: bars.instances.map(i => ({ output: i.modelData.name, regions: i.bar.regionInfo(), frames: i.bar.frameInfo() })),
                backgrounds: background.count,
                lockView: lockScreen.snapshot(),
                // The four windows (Stage 10d): open, mode, which view was loaded and why.
                windows: { polkit: polkitDialog.snapshot(), storageUnlock: storageUnlock.snapshot(),
                    launcher: launcherWindow.snapshot(), notificationPopups: notificationPopups.snapshot() },
                transitions: hooks.log,
                frames: FrameMeter.enabled ? FrameMeter.frames : null,   // SHELLF_FRAME_METER=1 only
                frameTimes: FrameMeter.enabled ? FrameMeter.recent : null,
                presentation: shell.cfg.presentation,
                workspaces: bars.instances.map(i => Object.assign({ output: i.modelData.name }, i.workspace.snapshot())),
                popovers: bars.instances.map(i => Object.assign({ output: i.modelData.name, open: i.bar.popoverName, notice: i.bar.expNotice, wide: i.bar.wide, width: i.bar.width }, i.bar.popoverInfo())),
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

        // The power menu (Stage 10e), for SUPER+SHIFT+Q on both compositors: the active skin's
        // power module (popover or in-bar expansion) on the focused output, as `popover power`.
        //   shellf ipc call shellf powerMenu      "open" | "closed" | "refused"
        function powerMenu(): string { return popover("power", ""); }

        // A hardware key (Stage 10e): the component's action by role ("up", "down") or id
        // ("toggleMute"), whatever step the config sets, so binds never hard-code an argument
        // shape.validate would refuse:
        //   shellf ipc call shellf key volume up | key microphone toggleMute | key brightness down
        // "ok" | "refused" (no such component or action, or disabled).
        function key(component: string, which: string): string {
            const c = { volume: volumeC, microphone: micC, brightness: brightnessC }[component];
            if (!c) return "refused";
            const a = c.actions.find((x) => x.enabled && (x.role === which || x.id === which));
            if (!a) return "refused";
            return c.invoke(a.id, a.arg ?? {}) ? "ok" : "refused";
        }

        // Toggle the launcher, for the compositor key bind (SUPER+SPACE):
        //   qs ipc -p ~/.local/share/shellf-live call shellf launcher
        // It opens on the focused output. Returns "open", "closed" or "refused" (still
        // loading, or a polkit or storage prompt is up).
        function launcher(): string {
            if (launcherC.state === "open") return launcherC.invoke("close", {}) ? "closed" : "refused";
            if (shell.dialogUp) return "refused";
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
        // Compact or expand every bar (presentation state; not saved):
        //   qs ipc -p ~/.local/share/shellf-live call shellf bar toggle
        // "compact" | "expanded" (the state after), or "refused: <why>".
        function bar(how: string): string {
            if (how === "compact") barPresentation.compact = true;
            else if (how === "expand") barPresentation.compact = false;
            else if (how === "toggle") barPresentation.compact = !barPresentation.compact;
            else return "refused: use compact, expand or toggle";
            return barPresentation.compact ? "compact" : "expanded";
        }

        function quit(): void { Qt.quit(); }
    }
}
