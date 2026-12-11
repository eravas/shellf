pragma ComponentBehavior: Bound

import QtQuick
import Quickshell
import "compositor"
import "lib"

// All shared model-layer services instantiated in one Scope (no visual types).
Scope {
    id: root
    required property var cfg
    required property bool configReady
    required property bool dryRun
    required property string stateDir
    property string externalThemePath: ""
    property bool tokensReady: true

    readonly property alias clock: clockModel
    readonly property alias battery: batteryModel
    readonly property alias profile: profileModel
    readonly property alias network: networkModel
    readonly property alias bluetooth: bluetoothModel
    readonly property alias storage: storageModel
    readonly property alias taskbar: taskbarModel
    readonly property alias layout: layoutModel
    readonly property alias compositor: compositorModel
    readonly property alias audio: audioModel
    readonly property alias mic: micModel
    readonly property alias brightness: brightnessModel
    readonly property alias power: powerModel
    readonly property alias theme: themeModel
    readonly property alias bar: barModel
    readonly property alias palette: paletteModel
    property string designTokensPath: ""
    signal paletteMade()
    readonly property alias sessionEnv: sessionEnvModel
    readonly property alias tray: trayModel
    readonly property alias polkit: polkitModel
    readonly property alias notifications: notificationModel
    readonly property alias wallpaper: wallpaperModel
    readonly property alias system: systemModel

    property bool stateDirReady: stateDir === ""
    Command { id: stateDirCmd; ms: root.cfg.deadlines.processMs }
    Component.onCompleted: if (root.stateDir !== "") stateDirCmd.run(["mkdir", "-p", "--", root.stateDir], () => { root.stateDirReady = true; })

    Tool {
        id: sharedMixerTool
        argv: ["pavucontrol-qt"]
        ms: root.cfg.deadlines.processMs
        skipEnv: sessionEnvModel.skipEnv
    }
    Tool {
        id: sharedTerminalTool
        enabled: root.configReady
        argv: root.cfg.apps.terminal
        ms: root.cfg.deadlines.processMs
        skipEnv: sessionEnvModel.skipEnv
    }

    ClockModel { id: clockModel }
    SystemModel {
        id: systemModel
        processMs: root.cfg.deadlines.processMs
        stateDir: root.stateDir
        stateDirReady: root.stateDirReady
        dryRun: root.dryRun
    }
    BatteryModel { id: batteryModel; readyMs: root.cfg.deadlines.serviceReadyMs }
    ProfileModel { id: profileModel; processMs: root.cfg.deadlines.processMs; dryRun: root.dryRun }
    NetworkModel {
        id: networkModel
        readyMs: root.cfg.deadlines.serviceReadyMs
        // Tests only: joining runs for real against a fake NetworkManager (nm-fake.py) while
        // everything else stays dry. The harness sets it only with a private system bus.
        dryRun: root.dryRun && Quickshell.env("SHELLF_NETWORK_FAKE") !== "1"
        terminal: root.cfg.apps.terminal
        skipEnv: sessionEnvModel.skipEnv
        sharedTerminal: sharedTerminalTool
    }
    BluetoothModel {
        id: bluetoothModel
        readyMs: root.cfg.deadlines.serviceReadyMs
        processMs: root.cfg.deadlines.processMs
        dryRun: root.dryRun
        terminal: root.cfg.apps.terminal
        skipEnv: sessionEnvModel.skipEnv
        sharedTerminal: sharedTerminalTool
    }
    StorageModel {
        id: storageModel
        enabled: root.configReady && root.cfg.storage.enabled
        processMs: root.cfg.deadlines.processMs
        automount: root.cfg.storage.automount
        skipEnv: sessionEnvModel.skipEnv
    }
    TaskbarModel {
        id: taskbarModel
        compositorKind: compositorModel.kind
    }
    Compositor {
        id: compositorModel
        enabled: root.configReady
        mode: root.cfg.compositor
        readyMs: root.cfg.deadlines.serviceReadyMs
        processMs: root.cfg.deadlines.processMs
        names: root.cfg.workspaces.names
    }
    LayoutModel {
        id: layoutModel
        kind: compositorModel.kind
        processMs: root.cfg.deadlines.processMs
        dryRun: root.dryRun
    }
    AudioModel {
        id: audioModel
        readyMs: root.cfg.deadlines.serviceReadyMs
        processMs: root.cfg.deadlines.processMs
        sharedMixer: sharedMixerTool
    }
    AudioModel {
        id: micModel
        source: true
        readyMs: root.cfg.deadlines.serviceReadyMs
        processMs: root.cfg.deadlines.processMs
        sharedMixer: sharedMixerTool
    }
    BrightnessModel { id: brightnessModel; processMs: root.cfg.deadlines.processMs }
    PowerModel {
        id: powerModel
        processMs: root.cfg.deadlines.processMs
        confirmMs: root.cfg.power.confirmMs
        dryRun: root.dryRun
    }
    ThemeModel {
        id: themeModel
        enabled: root.configReady && root.tokensReady
        defaultScheme: root.cfg.appearance.scheme
        externalThemePath: root.externalThemePath
        processMs: root.cfg.deadlines.processMs
        stateDir: root.stateDir
        stateDirReady: root.stateDirReady
        dryRun: root.dryRun
    }
    BarModel {
        id: barModel
        configured: root.cfg.bar.edge
        configReady: root.configReady
        stateDir: root.stateDir
        dryRun: root.dryRun
    }
    PaletteModel {
        id: paletteModel
        enabled: root.configReady && root.tokensReady && root.stateDirReady
        mode: root.cfg.appearance.palette
        harmony: root.cfg.appearance.harmony
        basePath: root.designTokensPath
        wallpaper: wallpaperModel.enabled && wallpaperModel.listed && wallpaperModel.savedRead ? wallpaperModel.currentPath : ""
        stateDir: root.stateDir
        processMs: root.cfg.deadlines.processMs
        // The loader first, so the programs that follow are written from the new colours.
        onChanged: { root.paletteMade(); Qt.callLater(themeModel.resync); }
    }
    SessionEnvModel { id: sessionEnvModel; processMs: root.cfg.deadlines.processMs }
    TrayModel {
        id: trayModel
        readyMs: root.cfg.deadlines.serviceReadyMs
        processMs: root.cfg.deadlines.processMs
    }
    PolkitModel {
        id: polkitModel
        enabled: root.configReady && root.cfg.polkit.enabled && Quickshell.env("SHELLF_POLKIT") !== "off"
        readyMs: root.cfg.deadlines.serviceReadyMs
        timeoutMs: root.cfg.polkit.timeoutMs
    }
    NotificationModel {
        id: notificationModel
        enabled: root.configReady && root.cfg.notifications.enabled && Quickshell.env("SHELLF_NOTIFICATIONS") !== "off"
        dndDefault: root.cfg.notifications.dnd
        timeoutMs: root.cfg.notifications.timeoutMs
        historyMax: root.cfg.notifications.historyMax
        popupsMax: root.cfg.notifications.popupsMax
        savedMax: root.cfg.notifications.savedMax
        savedDays: root.cfg.notifications.savedDays
        stateDir: root.stateDir
        readyMs: root.cfg.deadlines.serviceReadyMs
        processMs: root.cfg.deadlines.processMs
    }
    WallpaperModel {
        id: wallpaperModel
        enabled: root.configReady
        dryRun: root.dryRun
        cfg: root.cfg.wallpaper
        stateDir: root.stateDir
        processMs: root.cfg.deadlines.processMs
    }
}
