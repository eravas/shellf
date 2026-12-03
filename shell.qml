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
    StorageModel { id: storageModel; processMs: shell.cfg.deadlines.processMs; terminal: shell.cfg.apps.terminal }
    LauncherModel { id: launcherModel; processMs: shell.cfg.deadlines.processMs; argv: shell.cfg.apps.launcher }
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
                contracts: [clockC, launcherC, workspaceC, layoutC, volumeC, micC, brightnessC, batteryC,
                    networkC, bluetoothC, storageC, powerC, trayC, configC]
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
                dryRun: shell.dryRun,
                skin: { ok: plainSkin.ok, scheme: shell.cfg.appearance.scheme, error: plainSkin.error },
                presentation: shell.cfg.presentation,
                workspaces: bars.instances.map(i => Object.assign({ output: i.modelData.name }, i.workspace.snapshot())),
                popovers: bars.instances.map(i => ({ output: i.modelData.name, open: i.bar.popoverName })),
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
                    launcher: launcherC, layout: layoutC }[name];
            if (!c) return "refused";
            let a;
            try { a = JSON.parse(arg || "{}"); } catch (e) { return "refused"; }
            if (action === "menu" && bars.instances.length > 0) a.window = bars.instances[0].bar;
            return c.invoke(action, a) ? "ok" : "refused";
        }

        // Toggle a component's popover, for a compositor key bind (keyboard first):
        //   qs ipc -p ~/.local/share/shellf-live call shellf popover volume ""
        // Returns "open", "closed" or "refused" (no such component on that bar).
        function popover(component: string, output: string): string {
            const b = shell.barFor(output);
            if (!b) return "refused";
            if (b.bar.popoverName === component) { b.bar.closePopover(); return "closed"; }
            return b.bar.openPopover(component) ? "open" : "refused";
        }

        // Clean exit for the harness (Qt.quit works once startup has finished).
        function quit(): void { Qt.quit(); }
    }
}
