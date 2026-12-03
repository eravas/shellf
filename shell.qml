//@ pragma UseQApplication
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

// Wiring only: config → models → contracts → one bar per screen.
ShellRoot {
    id: shell

    Config { id: config }
    readonly property var cfg: config.values

    ClockModel { id: clockModel }
    BatteryModel { id: batteryModel; readyMs: shell.cfg.deadlines.serviceReadyMs }
    NetworkModel { id: networkModel; readyMs: shell.cfg.deadlines.serviceReadyMs }
    Compositor {
        id: compositor
        mode: shell.cfg.compositor
        readyMs: shell.cfg.deadlines.serviceReadyMs
        processMs: shell.cfg.deadlines.processMs
        names: shell.cfg.workspaces.names
    }

    ClockContract { id: clockC; input: clockModel.value; cfg: shell.cfg.clock }
    BatteryContract { id: batteryC; input: batteryModel.value; cfg: shell.cfg.battery }
    NetworkContract { id: networkC; input: networkModel.value }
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
            }

            Bar {
                id: barWin
                screen: perScreen.modelData
                edge: shell.cfg.bar.edge
                thickness: shell.cfg.bar.thickness
                modes: shell.cfg.presentation
                contracts: [clockC, batteryC, networkC, workspaceC, trayC, configC]
            }
        }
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
                workspaces: bars.instances.map(i => Object.assign({ output: i.modelData.name }, i.workspace.snapshot())),
            });
        }

        // Run a contract action, as a click would: `call shellf invoke tray activate '{"key":"x#1"}'`.
        // A `menu` opens at the given x/y on the first bar's window. Returns "ok" or "refused".
        function invoke(component: string, action: string, arg: string): string {
            const c = { tray: trayC }[component];
            if (!c) return "refused";
            let a;
            try { a = JSON.parse(arg || "{}"); } catch (e) { return "refused"; }
            if (action === "menu" && bars.instances.length > 0) a.window = bars.instances[0].bar;
            return c.invoke(action, a) ? "ok" : "refused";
        }

        // Clean exit for the harness (Qt.quit works once startup has finished).
        function quit(): void { Qt.quit(); }
    }
}
