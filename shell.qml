//@ pragma UseQApplication
//@ pragma IconTheme Papirus
// ^ Desktop and notification icons are resolved through this theme (read at launch only).
// ^ Quickshell needs QApplication to show platform menus (tray item menus).
pragma ComponentBehavior: Bound

import QtQuick
import Quickshell
import "config"
import "config/tiles.mjs" as Tiles
import "model"
import "contract"
import "presentation"
import "presentation/common"
import "presentation/ui"

// Top-level wiring: Config -> Services (model/) -> ShellContracts (contract/) -> per-screen Bars,
// session overlay hosts, and ShellIpc.
ShellRoot {
    id: shellRoot

    Config { id: cfgLoader }
    readonly property var cfg: cfgLoader.values
    readonly property bool dryRun: Quickshell.env("SHELLF_DRY_RUN") === "1" || cfg.dryRun
    readonly property string stateDir: Quickshell.env("SHELLF_STATE_DIR") || `${Quickshell.env("XDG_STATE_HOME") || Quickshell.env("HOME") + "/.local/state"}/shellf`

    readonly property alias services: servicesScope
    readonly property alias contracts: contractsScope
    readonly property alias tokenLoader: tokenLoaderObj
    readonly property alias barPresentation: barStateObj
    readonly property alias hooks: transitionHooks
    readonly property alias bars: barVariants
    readonly property alias lockScreen: lockScreenHost
    readonly property alias polkitDialog: polkitDialogHost
    readonly property alias storageUnlock: storageUnlockHost
    readonly property alias networkJoin: networkJoinHost
    readonly property alias notificationPopups: notificationPopupsHost
    readonly property alias cheatsheetWindow: cheatsheetWindowHost
    readonly property alias codexWindow: codexWindowHost
    readonly property alias invokeFlash: invokeFlashHost

    TokenLoader {
        id: tokenLoaderObj
        scheme: servicesScope.theme.scheme
    }
    Transitions { id: transitionHooks; motion: shellRoot.cfg.appearance.motion }

    QtObject {
        id: barStateObj
        property bool compact: false
        readonly property bool cfgCompact: shellRoot.cfg.bar.compact
        onCfgCompactChanged: if (cfgLoader.ready) compact = cfgCompact
        readonly property string edge: shellRoot.cfg.bar.edge
        readonly property bool horizontal: edge === "top" || edge === "bottom"
        readonly property int expandedThickness: shellRoot.cfg.bar.thickness > 0
            ? shellRoot.cfg.bar.thickness
            : (Tokens.ok ? (horizontal ? Tokens.t.bar.horizontal : Tokens.t.bar.expanded) : (horizontal ? 44 : 96))
        readonly property int compactThickness: Tokens.ok
            ? Math.min(expandedThickness, horizontal ? Tokens.t.bar.horizontalCompact : Tokens.t.bar.compact)
            : expandedThickness
        readonly property int thickness: compact ? compactThickness : expandedThickness
        readonly property string ground: Tokens.ok ? Tokens.t.color.transparent : "transparent"
        readonly property var motionTokens: Tokens.ok ? Tokens.t.motion : null
        readonly property int expansionWidth: Tokens.ok ? Tokens.t.bar.panelWidth : 268
        readonly property string motion: shellRoot.cfg.appearance.motion
        property var tiles: Tiles.normalizeTiles(shellRoot.cfg.bar.tiles)
        readonly property var condenseOrder: Tiles.normalizeCondenseOrder(shellRoot.cfg.bar.condenseOrder)
        readonly property string rawTilesJson: JSON.stringify(shellRoot.cfg.bar.tiles)
        onRawTilesJsonChanged: tiles = Tiles.normalizeTiles(shellRoot.cfg.bar.tiles)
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
        externalThemePath: tokenLoaderObj.tokensPath
        tokensReady: tokenLoaderObj.ready
    }

    ShellContracts {
        id: contractsScope
        services: servicesScope
        cfg: shellRoot.cfg
        configStatus: cfgLoader.status
        tokenNotices: tokenLoaderObj.notices
    }

    function closeOverlays(except, exceptBar) {
        if (except !== "popover") for (const i of barVariants.instances) if (!exceptBar || i.bar !== exceptBar) i.bar.exitBarFocus();
        if (except !== "cheatsheet") cheatsheetWindowHost.open = false;
        if (except !== "codex") codexWindowHost.open = false;
    }

    LockScreen {
        id: lockScreenHost
        contract: contractsScope.lock
        clock: contractsScope.clock
        transitions: transitionHooks
        holdMaxMs: shellRoot.cfg.lock.transitionMaxMs
        allowEmpty: shellRoot.cfg.lock.allowEmpty
        focusName: servicesScope.compositor.value.focusedOutput || ""
    }
    readonly property bool locked: lockScreenHost.lockWanted
    onLockedChanged: if (locked) closeOverlays("")

    readonly property var focusScreen: {
        const want = servicesScope.compositor.value.focusedOutput || "";
        const b = barVariants.instances.find(i => i.modelData.name === want) ?? barVariants.instances[0] ?? null;
        return b ? b.modelData : null;
    }

    PolkitDialog {
        id: polkitDialogHost
        contract: contractsScope.polkit
        screen: shellRoot.focusScreen
    }
    NotificationPopups {
        id: notificationPopupsHost
        contract: contractsScope.notifications
        edge: shellRoot.cfg.bar.edge
        screen: shellRoot.focusScreen
        suppressed: shellRoot.locked || barVariants.instances.some(i => i.bar.popoverName === "notifications")
    }
    StorageUnlock {
        id: storageUnlockHost
        contract: contractsScope.storage
        screen: shellRoot.focusScreen
    }
    NetworkJoin {
        id: networkJoinHost
        contract: contractsScope.network
        screen: shellRoot.focusScreen
    }
    CheatsheetWindow {
        id: cheatsheetWindowHost
        compositorKind: servicesScope.compositor.kind
        screen: shellRoot.focusScreen
    }
    CodexWindow {
        id: codexWindowHost
        contracts: contractsScope
        barState: barStateObj
        barInfo: () => {
            const i = shellRoot.barFor("");
            return i ? { tiles: i.bar.tileInfo(), width: i.bar.width, height: i.bar.height, edge: i.bar.edge, thickness: i.bar.thickness } : null;
        }
        screen: shellRoot.focusScreen
    }
    InvokeFlashWindow {
        id: invokeFlashHost
        screen: shellRoot.focusScreen
    }

    readonly property bool dialogUp: polkitDialogHost.open || storageUnlockHost.open || networkJoinHost.open
    onDialogUpChanged: if (dialogUp) closeOverlays("")

    Variants {
        id: barVariants
        model: cfgLoader.ready && tokenLoaderObj.ready ? Quickshell.screens : []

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
