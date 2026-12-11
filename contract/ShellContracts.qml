pragma ComponentBehavior: Bound

import QtQuick
import Quickshell
import "clock.mjs" as ClockC
import "battery.mjs" as BatteryC
import "volume.mjs" as VolumeC
import "brightness.mjs" as BrightnessC
import "level.mjs" as LevelV
import "power.mjs" as PowerC
import "theme.mjs" as ThemeC
import "bar.mjs" as BarC
import "network.mjs" as NetworkC
import "bluetooth.mjs" as BluetoothC
import "storage.mjs" as StorageC
import "taskbar.mjs" as TaskbarC
import "layout.mjs" as LayoutC
import "config.mjs" as ConfigC
import "tray.mjs" as TrayC
import "polkit.mjs" as PolkitC
import "notifications.mjs" as NotificationsC
import "wallpaper.mjs" as WallpaperC
import "system.mjs" as SystemC

// Shared Contract instances derived from model outputs (WorkspaceContract stays per-bar).
Scope {
    id: root
    required property var services
    required property var cfg
    required property var configStatus
    required property var tokenNotices

    readonly property alias clock: clockC
    readonly property alias battery: batteryC
    readonly property alias volume: volumeC
    readonly property alias microphone: micC
    readonly property alias brightness: brightnessC
    readonly property alias power: powerC
    readonly property alias theme: themeC
    readonly property alias bar: barC
    readonly property alias network: networkC
    readonly property alias bluetooth: bluetoothC
    readonly property alias storage: storageC
    readonly property alias taskbar: taskbarC
    readonly property alias layout: layoutC
    readonly property alias config: configC
    readonly property alias tray: trayC
    readonly property alias polkit: polkitC
    readonly property alias notifications: notificationsC
    readonly property alias wallpaper: wallpaperC
    readonly property alias system: systemC

    readonly property var sharedForBar: [
        clockC, notificationsC, taskbarC, layoutC, volumeC, micC, brightnessC, batteryC,
        networkC, bluetoothC, storageC, powerC, themeC, trayC, polkitC, configC, wallpaperC, systemC, barC
    ]

    readonly property var invokeMap: {
        const m = {};
        for (const c of sharedForBar) {
            if (c !== clockC && c !== configC) m[c.name] = c;
        }
        return m;
    }

    Contract { id: clockC; name: "clock"; out: ClockC.derive(root.services.clock.value, root.cfg.clock) }
    Contract {
        id: batteryC
        name: "battery"
        handler: root.services.profile
        out: BatteryC.derive(root.services.battery.value, root.cfg.battery, root.services.profile.value)
    }
    Contract {
        id: volumeC
        name: "volume"
        handler: root.services.audio
        out: VolumeC.derive(root.services.audio.value, root.cfg.volume)
        validateFn: (o, id, arg) => LevelV.validate(name, o, id, arg)
    }
    Contract {
        id: micC
        name: "microphone"
        handler: root.services.mic
        out: VolumeC.derive(root.services.mic.value, root.cfg.volume)
        validateFn: (o, id, arg) => LevelV.validate(name, o, id, arg)
    }
    Contract {
        id: brightnessC
        name: "brightness"
        handler: root.services.brightness
        out: BrightnessC.derive(root.services.brightness.value, root.cfg.brightness)
        validateFn: (o, id, arg) => LevelV.validate(name, o, id, arg)
    }
    Contract { id: powerC; name: "power"; handler: root.services.power; out: PowerC.derive(root.services.power.value) }
    Contract { id: barC; name: "bar"; handler: root.services.bar; out: BarC.derive(root.services.bar.value) }
    Contract { id: themeC; name: "theme"; handler: root.services.theme; out: ThemeC.derive(Object.assign({ palette: root.services.palette.value }, root.services.theme.value)) }
    Contract {
        id: networkC
        name: "network"
        handler: root.services.network
        out: NetworkC.derive(root.services.network.value)
        validateFn: NetworkC.validate
    }
    Contract { id: bluetoothC; name: "bluetooth"; handler: root.services.bluetooth; out: BluetoothC.derive(root.services.bluetooth.value) }
    Contract {
        id: storageC
        name: "storage"
        handler: root.services.storage
        out: StorageC.derive(root.services.storage.value)
        validateFn: StorageC.validate
    }
    Contract {
        id: taskbarC
        name: "taskbar"
        handler: root.services.taskbar
        out: TaskbarC.derive(root.services.taskbar.value)
        validateFn: TaskbarC.validate
        invokeHandler: (id, arg) => handler ? handler.act(arg.key, id) : "taskbar has no handler"
        function captureSource(key) { return handler && handler.captureSourceFor ? handler.captureSourceFor(key) : null; }
    }
    Contract { id: layoutC; name: "layout"; handler: root.services.layout; out: LayoutC.derive(root.services.layout.value, root.cfg.layout) }
    Contract {
        id: configC
        name: "config"
        out: ConfigC.derive(Object.assign({}, root.configStatus, {
            notices: (root.configStatus.notices ?? []).concat(
                root.tokenNotices.map(n => ({ key: "appearance.tokens", message: n })),
                root.services.sessionEnv.value.notices
            )
        }))
    }
    Contract {
        id: trayC
        name: "tray"
        handler: root.services.tray
        out: TrayC.derive(root.services.tray.value)
        validateFn: TrayC.validate
        invokeHandler: (id, arg) => handler ? handler.act(arg.key, id, arg) : "tray has no handler"
    }
    Contract {
        id: polkitC
        name: "polkit"
        handler: root.services.polkit
        out: PolkitC.derive(root.services.polkit.value)
        validateFn: PolkitC.validate
    }
    Contract {
        id: notificationsC
        name: "notifications"
        handler: root.services.notifications
        out: NotificationsC.derive(root.services.notifications.value, root.cfg.notifications)
    }
    Contract { id: systemC; name: "system"; handler: root.services.system; out: SystemC.derive(root.services.system.value) }
    Contract { id: wallpaperC; name: "wallpaper"; handler: root.services.wallpaper; out: WallpaperC.derive(root.services.wallpaper.value) }
}
