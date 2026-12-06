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
import "config"
import "model"
import "contract"
import "presentation/common/skinmanifest.mjs" as SM
import "presentation"
import "presentation/common"

// Top-level wiring: Config → Services (model/) → ShellContracts (contract/) → per-screen Bars,
// session overlay hosts, and ShellIpc.
ShellRoot {
    id: shellRoot

    Config { id: cfgLoader }
    readonly property var cfg: cfgLoader.values
    readonly property bool dryRun: Quickshell.env("SHELLF_DRY_RUN") === "1" || cfg.dryRun
    readonly property string stateDir: Quickshell.env("SHELLF_STATE_DIR") || `${Quickshell.env("XDG_STATE_HOME") || Quickshell.env("HOME") + "/.local/state"}/shellf`

    readonly property alias services: servicesScope
    readonly property alias contracts: contractsScope
    readonly property alias activeSkin: activeSkinObj
    readonly property alias barPresentation: barStateObj
    readonly property alias hooks: transitionHooks
    readonly property alias bars: barVariants
    readonly property alias background: backgroundHost
    readonly property alias lockScreen: lockScreenHost
    readonly property alias polkitDialog: polkitDialogHost
    readonly property alias storageUnlock: storageUnlockHost
    readonly property alias launcherWindow: launcherWindowHost
    readonly property alias notificationPopups: notificationPopupsHost
    readonly property alias cheatsheetWindow: cheatsheetWindowHost

    SkinHost {
        id: activeSkinObj
        requested: shellRoot.cfg.appearance.skin
        scheme: servicesScope.theme.scheme
        enabled: cfgLoader.ready
        locked: shellRoot.locked
    }
    Transitions { id: transitionHooks; motion: shellRoot.cfg.appearance.motion }

    QtObject {
        id: barStateObj
        property bool compact: false
        readonly property bool cfgCompact: shellRoot.cfg.bar.compact
        onCfgCompactChanged: if (cfgLoader.ready) compact = cfgCompact
        readonly property var geometry: SM.barGeometry(shellRoot.cfg.bar.thickness, activeSkinObj.ok ? activeSkinObj.manifest : null)
        readonly property int thickness: compact ? geometry.compact : geometry.expanded
        readonly property string ground: geometry.ground
        readonly property string edge: shellRoot.cfg.bar.edge
        readonly property var expansion: activeSkinObj.ok && activeSkinObj.manifest ? activeSkinObj.manifest.bar : null
        readonly property string motion: shellRoot.cfg.appearance.motion
        onCompactChanged: transitionHooks.compact(compact)
    }
    Connections {
        target: cfgLoader
        function onReadyChanged() { if (cfgLoader.ready) barStateObj.compact = shellRoot.cfg.bar.compact; }
    }

    Services {
        id: servicesScope
        cfg: shellRoot.cfg
        configReady: cfgLoader.ready
        dryRun: shellRoot.dryRun
        stateDir: shellRoot.stateDir
        externalThemePath: activeSkinObj.externalThemePath
        skinResolved: activeSkinObj.resolved
    }

    ShellContracts {
        id: contractsScope
        services: servicesScope
        cfg: shellRoot.cfg
        configStatus: cfgLoader.status
        skinNotices: activeSkinObj.notices
    }

    function closeOverlays(except, exceptBar) {
        if (except !== "popover") for (const i of barVariants.instances) if (!exceptBar || i.bar !== exceptBar) i.bar.closePopover();
        if (except !== "launcher" && contractsScope.launcher.state === "open") contractsScope.launcher.invoke("close", {});
        if (except !== "cheatsheet") cheatsheetWindowHost.open = false;
    }

    LockScreen {
        id: lockScreenHost
        contract: contractsScope.lock
        clock: contractsScope.clock
        modes: shellRoot.cfg.presentation
        skinHost: activeSkinObj
        transitions: transitionHooks
        holdMaxMs: shellRoot.cfg.lock.transitionMaxMs
        allowEmpty: shellRoot.cfg.lock.allowEmpty
        focusName: servicesScope.compositor.value.focusedOutput || ""
    }
    readonly property bool locked: contractsScope.lock.detail.wantLocked
    onLockedChanged: if (locked) closeOverlays("")

    readonly property var focusScreen: {
        const want = servicesScope.compositor.value.focusedOutput || "";
        const b = barVariants.instances.find(i => i.modelData.name === want) ?? barVariants.instances[0] ?? null;
        return b ? b.modelData : null;
    }

    PolkitDialog {
        id: polkitDialogHost
        contract: contractsScope.polkit
        modes: shellRoot.cfg.presentation
        skinHost: activeSkinObj
        screen: shellRoot.focusScreen
    }
    BackgroundHost {
        id: backgroundHost
        skinHost: activeSkinObj
        barState: barStateObj
        transitions: transitionHooks
    }
    NotificationPopups {
        id: notificationPopupsHost
        contract: contractsScope.notifications
        modes: shellRoot.cfg.presentation
        skinHost: activeSkinObj
        edge: shellRoot.cfg.bar.edge
        screen: shellRoot.focusScreen
        suppressed: shellRoot.locked || barVariants.instances.some(i => i.bar.popoverName === "notifications")
    }
    StorageUnlock {
        id: storageUnlockHost
        contract: contractsScope.storage
        modes: shellRoot.cfg.presentation
        skinHost: activeSkinObj
        screen: shellRoot.focusScreen
    }
    LauncherWindow {
        id: launcherWindowHost
        contract: contractsScope.launcher
        modes: shellRoot.cfg.presentation
        skinHost: activeSkinObj
        screen: shellRoot.focusScreen
    }
    CheatsheetWindow {
        id: cheatsheetWindowHost
        compositorKind: servicesScope.compositor.kind
        skinHost: activeSkinObj
        scheme: servicesScope.theme.scheme
        screen: shellRoot.focusScreen
    }

    readonly property bool dialogUp: polkitDialogHost.open || storageUnlockHost.open
    onDialogUpChanged: if (dialogUp) closeOverlays("")
    readonly property bool externalNotifOpen: contractsScope.notifications.detail.external === "swaync" && !!contractsScope.notifications.detail.panelOpen
    function syncExternalNotif() {
        if (externalNotifOpen) {
            closeOverlays("popover");
            const b = barFor("");
            if (b && b.bar.popoverName !== "notifications") b.bar.openPopover("notifications");
        } else {
            for (const i of barVariants.instances)
                if (i.bar.popoverName === "notifications") i.bar.closePopover();
        }
    }
    onExternalNotifOpenChanged: Qt.callLater(syncExternalNotif)
    Connections {
        target: contractsScope.launcher
        function onStateChanged() { if (contractsScope.launcher.state === "open") shellRoot.closeOverlays("launcher"); }
    }

    Variants {
        id: barVariants
        model: cfgLoader.ready && activeSkinObj.resolved ? Quickshell.screens : []

        Scope {
            id: perScreen
            required property var modelData
            readonly property alias workspace: workspaceC
            readonly property alias bar: barWin

            WorkspaceContract {
                id: workspaceC
                input: servicesScope.compositor.value
                cfg: shellRoot.cfg.workspaces
                output: perScreen.modelData.name
                target: servicesScope.compositor
            }
            Connections {
                target: workspaceC
                function onDetailChanged() { transitionHooks.workspace(workspaceC.output, workspaceC.detail.slot ?? null, workspaceC.detail.slotCount ?? 0); }
            }
            Component.onCompleted: transitionHooks.workspace(workspaceC.output, workspaceC.detail.slot ?? null, workspaceC.detail.slotCount ?? 0)

            Bar {
                id: barWin
                screen: perScreen.modelData
                edge: shellRoot.cfg.bar.edge
                barState: barStateObj
                modes: shellRoot.cfg.presentation
                skinHost: activeSkinObj
                transitions: transitionHooks
                contracts: [workspaceC].concat(contractsScope.sharedForBar)
                onPopoverOpening: shellRoot.closeOverlays("barSwitch", barWin)
            }
        }
    }

    function barFor(output) {
        const want = output || servicesScope.compositor.value.focusedOutput || "";
        return barVariants.instances.find(i => i.modelData.name === want) ?? barVariants.instances[0] ?? null;
    }

    ShellIpc { rootShell: shellRoot }
}
