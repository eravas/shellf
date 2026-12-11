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
    readonly property alias polkitDialog: polkitDialogHost
    readonly property alias storageUnlock: storageUnlockHost
    readonly property alias networkJoin: networkJoinHost
    readonly property alias notificationPopups: notificationPopupsHost
    readonly property alias cheatsheetWindow: cheatsheetWindowHost

    TokenLoader {
        id: tokenLoaderObj
        scheme: servicesScope.theme.scheme
        generatedPath: shellRoot.stateDir !== "" ? `${shellRoot.stateDir}/tokens.json` : ""
    }
    Transitions { id: transitionHooks; motion: shellRoot.cfg.appearance.motion }

    QtObject {
        id: barStateObj
        property bool compact: false
        readonly property bool cfgCompact: shellRoot.cfg.bar.compact
        onCfgCompactChanged: if (cfgLoader.ready) compact = cfgCompact
        readonly property string edge: shellRoot.barEdge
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
        designTokensPath: tokenLoaderObj.designPath
        onPaletteMade: tokenLoaderObj.reloadGenerated()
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
    }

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
        edge: shellRoot.wantedEdge
        screen: shellRoot.focusScreen
        suppressed: barVariants.instances.some(i => i.bar.popoverName === "notifications")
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

    readonly property bool dialogUp: polkitDialogHost.open || storageUnlockHost.open || networkJoinHost.open
    onDialogUpChanged: if (dialogUp) closeOverlays("")

    // The edge the bars are on. Turning from upright to level or back makes them again: changed in
    // place, their sizes and anchors follow one after the other, and those that go first measure
    // against the old shape and stay wrong. The old bars are gone before the edge changes. An open
    // Codex is opened again on the new one: its Binding page is where the edge is chosen.
    property string barEdge: ""
    property bool turning: false
    readonly property string wantedEdge: servicesScope.bar.edge
    property var bookmark: null   // { output, chapter }
    onWantedEdgeChanged: {
        const level = (e) => e === "top" || e === "bottom";
        if (barEdge === "" || (!turning && level(barEdge) === level(wantedEdge))) { barEdge = wantedEdge; return; }
        const read = barVariants.instances.find(i => i.bar.codexInfo().open);
        if (read) bookmark = { output: read.modelData.name, chapter: read.bar.codexInfo().chapter };
        turning = true;
        turned.restart();
    }
    Timer {
        id: turned
        interval: 1   // not callLater: that still runs before the old bars are destroyed
        onTriggered: { shellRoot.barEdge = shellRoot.wantedEdge; shellRoot.turning = false; }
    }

    Variants {
        id: barVariants
        model: cfgLoader.ready && tokenLoaderObj.ready && !shellRoot.turning ? Quickshell.screens : []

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
                edge: shellRoot.barEdge
                barState: barStateObj
                transitions: transitionHooks
                contracts: [workspaceC].concat(contractsScope.sharedForBar)
                onPopoverOpening: shellRoot.closeOverlays("barSwitch", barWin)
                onIntroReadyChanged: {
                    const at = shellRoot.bookmark;
                    if (!introReady || !at || at.output !== perScreen.modelData.name) return;
                    shellRoot.bookmark = null;
                    if (!shellRoot.dialogUp) barWin.openCodex(at.chapter);
                }
            }
        }
    }

    function barFor(output) {
        const want = output || servicesScope.compositor.value.focusedOutput || "";
        return barVariants.instances.find(i => i.modelData.name === want) ?? barVariants.instances[0] ?? null;
    }

    ShellIpc { rootShell: shellRoot }
}
