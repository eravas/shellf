pragma ComponentBehavior: Bound

import QtQuick
import Quickshell

// Shared Contract instances derived from model outputs (WorkspaceContract stays per-bar).
Scope {
    id: root
    required property var services
    required property var cfg
    required property var configStatus
    required property var skinNotices

    readonly property alias clock: clockC
    readonly property alias battery: batteryC
    readonly property alias volume: volumeC
    readonly property alias microphone: micC
    readonly property alias brightness: brightnessC
    readonly property alias power: powerC
    readonly property alias theme: themeC
    readonly property alias network: networkC
    readonly property alias bluetooth: bluetoothC
    readonly property alias storage: storageC
    readonly property alias launcher: launcherC
    readonly property alias layout: layoutC
    readonly property alias config: configC
    readonly property alias tray: trayC
    readonly property alias polkit: polkitC
    readonly property alias notifications: notificationsC
    readonly property alias wallpaper: wallpaperC
    readonly property alias lock: lockC

    readonly property var sharedForBar: [
        clockC, notificationsC, launcherC, layoutC, volumeC, micC, brightnessC, batteryC,
        networkC, bluetoothC, storageC, powerC, themeC, trayC, polkitC, configC, wallpaperC
    ]

    readonly property var invokeMap: ({
        tray: trayC, volume: volumeC, brightness: brightnessC, battery: batteryC, power: powerC,
        theme: themeC, microphone: micC, network: networkC, bluetooth: bluetoothC, storage: storageC,
        launcher: launcherC, layout: layoutC, notifications: notificationsC, polkit: polkitC,
        lock: lockC, wallpaper: wallpaperC
    })

    ClockContract { id: clockC; input: root.services.clock.value; cfg: root.cfg.clock }
    BatteryContract {
        id: batteryC
        input: root.services.battery.value
        cfg: root.cfg.battery
        profile: root.services.profile.value
        handler: root.services.profile
    }
    VolumeContract { id: volumeC; input: root.services.audio.value; cfg: root.cfg.volume; handler: root.services.audio }
    VolumeContract { id: micC; name: "microphone"; input: root.services.mic.value; cfg: root.cfg.volume; handler: root.services.mic }
    BrightnessContract { id: brightnessC; input: root.services.brightness.value; cfg: root.cfg.brightness; handler: root.services.brightness }
    PowerContract { id: powerC; input: root.services.power.value; handler: root.services.power }
    ThemeContract { id: themeC; input: root.services.theme.value; handler: root.services.theme }
    NetworkContract { id: networkC; input: root.services.network.value; handler: root.services.network }
    BluetoothContract { id: bluetoothC; input: root.services.bluetooth.value; handler: root.services.bluetooth }
    StorageContract { id: storageC; input: root.services.storage.value; handler: root.services.storage }
    LauncherContract { id: launcherC; input: root.services.launcher.value; handler: root.services.launcher }
    LayoutContract { id: layoutC; input: root.services.layout.value; cfg: root.cfg.layout; handler: root.services.layout }
    ConfigContract {
        id: configC
        input: Object.assign({}, root.configStatus, {
            notices: (root.configStatus.notices ?? []).concat(
                root.skinNotices.map(n => ({ key: "appearance.skin", message: n })),
                root.services.sessionEnv.value.notices
            )
        })
    }
    TrayContract { id: trayC; input: root.services.tray.value; handler: root.services.tray }
    PolkitContract { id: polkitC; input: root.services.polkit.value; handler: root.services.polkit }
    NotificationsContract { id: notificationsC; input: root.services.notifications.value; cfg: root.cfg.notifications; handler: root.services.notifications }
    WallpaperContract { id: wallpaperC; input: root.services.wallpaper.value; handler: root.services.wallpaper }
    LockContract { id: lockC; input: root.services.lock.value; handler: root.services.lock }
}
