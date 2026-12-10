pragma ComponentBehavior: Bound

import QtQuick
import "astrolabe.mjs" as Astro

// Fullscreen Two-Page Bound Grimoire Codex with flat swallowtail `alt` ribbon bookmark menu
// near the left edge of the left (Verso) page. Pure QtQuick + Tokens (zero shaders).
Item {
    id: root

    property var contracts: null
    property var barState: null
    property string chapter: "aether"
    signal closeRequested()

    readonly property var tk: Tokens.ok ? Tokens.t : null
    readonly property var col: tk ? tk.color : null
    readonly property var chapters: [
        { id: "aether",       num: "I · 🜁",   name: "Aether",       liber: "LIBER I",   head: "AETHER & PLANISPHERE",  verso: "f. 01v · Celestial Astrolabe", recto: "Network Inscriptions · f. 01r" },
        { id: "familiars",    num: "II · ᛒ",  name: "Familiars",    liber: "LIBER II",  head: "FAMILIARS TOPOLOGY",    verso: "f. 02v · Binding Node Graph",  recto: "Bluetooth Ledger · f. 02r" },
        { id: "resonance",    num: "III · ♫", name: "Resonance",    liber: "LIBER III", head: "HARMONIC RESONANCE",    verso: "f. 03v · Standing Wave",       recto: "15-Tick Mixers · f. 03r" },
        { id: "illumination", num: "IV · ☼",  name: "Illumination", liber: "LIBER IV",  head: "INK, VELLUM & PLATES",  verso: "f. 04v · 19-Token Specimen",   recto: "Illumination Rites · f. 04r" },
        { id: "binding",      num: "V · ⊞",   name: "Binding",      liber: "LIBER V",   head: "FOLIO BINDING & EDGE",  verso: "f. 05v · regions.mjs Layout",  recto: "Bar & Keybinds · f. 05r" },
        { id: "colophon",     num: "VI · §",  name: "Colophon",     liber: "LIBER VI",  head: "COLOPHON & DAEMONS",    verso: "f. 06v · Fault Boundary",      recto: "Decoupled Services · f. 06r" },
    ]
    readonly property var activeMeta: {
        for (let i = 0; i < chapters.length; i++) {
            if (chapters[i].id === chapter) return chapters[i];
        }
        return chapters[0];
    }

    readonly property string star: plateLd.item ? plateLd.item.selected : ""
    // Chapter I from the keyboard (CodexWindow.qml): false when there is no plate or no star.
    function stepStar(delta) { return plateLd.item ? plateLd.item.step(delta, true) : false; }
    function pickStar() { return plateLd.item ? plateLd.item.activate() : false; }

    // Scan while the plate is shown, as the popover does: without it only known networks are listed.
    property bool scanning: false
    function scan(on) {
        const c = contracts ? contracts.network : null;
        if (!c || on === scanning) return;
        const a = c.actions.find(x => x.role === (on ? "open" : "dismiss") && x.enabled);
        if (a) c.invoke(a.id, a.arg);
        scanning = on && !!a;
    }
    onChapterChanged: scan(chapter === "aether")
    Component.onCompleted: scan(chapter === "aether")
    Component.onDestruction: scan(false)

    function stepChapter(delta) {
        let idx = 0;
        for (let i = 0; i < chapters.length; i++) {
            if (chapters[i].id === chapter) { idx = i; break; }
        }
        const next = (idx + delta + chapters.length) % chapters.length;
        chapter = chapters[next].id;
    }

    Rectangle {
        anchors.fill: parent
        color: root.col ? root.col.surface : "transparent"
        border.width: root.tk ? root.tk.border.plate : 1
        border.color: root.col ? root.col.frame : "transparent"

        // Top running header (printed book style)
        Rectangle {
            id: runningHead
            anchors.top: parent.top
            anchors.left: parent.left
            anchors.right: parent.right
            height: 36   // token-lint: allow (codex running header height)
            color: root.col ? root.col.recess : "transparent"

            Rectangle {
                anchors.bottom: parent.bottom
                anchors.left: parent.left
                anchors.right: parent.right
                height: root.tk ? root.tk.border.hairline : 1
                color: root.col ? root.col.line : "transparent"
            }

            Row {
                anchors.left: parent.left
                anchors.leftMargin: 20   // token-lint: allow (running header inset)
                anchors.verticalCenter: parent.verticalCenter
                spacing: 8   // token-lint: allow (header item spacing)
                BText { role: "mono"; size: "code"; weight: "bold"; color: root.col ? root.col.accent : "transparent"; text: "❖" }
                BText { role: "mono"; size: "code"; weight: "bold"; color: root.col ? root.col.inkMuted : "transparent"; text: "CODEX SHELLF · " + root.activeMeta.liber }
            }

            BText {
                anchors.centerIn: parent
                role: "mono"; size: "code"; weight: "bold"
                color: root.col ? root.col.accent : "transparent"
                text: "┼"
            }

            Row {
                anchors.right: parent.right
                anchors.rightMargin: 20   // token-lint: allow (running header inset)
                anchors.verticalCenter: parent.verticalCenter
                spacing: 12   // token-lint: allow (header right spacing)
                BText {
                    anchors.verticalCenter: parent.verticalCenter
                    role: "mono"; size: "code"
                    color: root.col ? root.col.inkMuted : "transparent"
                    text: root.activeMeta.head
                }
                Rectangle {
                    width: closeLbl.implicitWidth + 14   // token-lint: allow (button horizontal padding)
                    height: 22   // token-lint: allow (close button height)
                    color: root.col ? root.col.surface : "transparent"
                    border.width: root.tk ? root.tk.border.hairline : 1
                    border.color: root.col ? root.col.frame : "transparent"
                    BText {
                        id: closeLbl
                        anchors.centerIn: parent
                        role: "mono"; size: "code"; weight: "bold"
                        color: root.col ? root.col.ink : "transparent"
                        text: "ESC · CLOSE"
                    }
                    MouseArea {
                        anchors.fill: parent
                        cursorShape: Qt.PointingHandCursor
                        onClicked: root.closeRequested()
                    }
                }
            }
        }

        // Bottom running footer (folio pagination)
        Rectangle {
            id: runningFoot
            anchors.bottom: parent.bottom
            anchors.left: parent.left
            anchors.right: parent.right
            height: 28   // token-lint: allow (codex running footer height)
            color: root.col ? root.col.recess : "transparent"

            Rectangle {
                anchors.top: parent.top
                anchors.left: parent.left
                anchors.right: parent.right
                height: root.tk ? root.tk.border.hairline : 1
                color: root.col ? root.col.line : "transparent"
            }

            BText {
                anchors.left: parent.left
                anchors.leftMargin: 22   // token-lint: allow (footer inset)
                anchors.verticalCenter: parent.verticalCenter
                role: "mono"; size: "micro"
                color: root.col ? root.col.inkGhost : "transparent"
                text: root.activeMeta.verso
            }
            BText {
                anchors.centerIn: parent
                role: "mono"; size: "micro"
                color: root.col ? root.col.inkGhost : "transparent"
                text: "·"
            }
            BText {
                anchors.right: parent.right
                anchors.rightMargin: 22   // token-lint: allow (footer inset)
                anchors.verticalCenter: parent.verticalCenter
                role: "mono"; size: "micro"
                color: root.col ? root.col.inkGhost : "transparent"
                text: root.activeMeta.recto
            }
        }

        // Two-page open spread + central stitched spine
        Item {
            id: spreadArea
            anchors.top: runningHead.bottom
            anchors.bottom: runningFoot.top
            anchors.left: parent.left
            anchors.right: parent.right

            // Central stitched spine gutter
            Rectangle {
                id: spine
                anchors.horizontalCenter: parent.horizontalCenter
                anchors.top: parent.top
                anchors.bottom: parent.bottom
                width: 18   // token-lint: allow (central codex spine width)
                color: root.col ? root.col.recess : "transparent"

                Rectangle { anchors.left: parent.left; anchors.top: parent.top; anchors.bottom: parent.bottom; width: 1; color: root.col ? root.col.line : "transparent" }   // token-lint: allow (spine hairline)
                Rectangle { anchors.right: parent.right; anchors.top: parent.top; anchors.bottom: parent.bottom; width: 1; color: root.col ? root.col.line : "transparent" }   // token-lint: allow (spine hairline)

                Column {
                    anchors.centerIn: parent
                    spacing: 92   // token-lint: allow (signature stitch spacing)
                    Repeater {
                        model: 4   // token-lint: allow (four stitched spine signatures)
                        BText { role: "mono"; size: "code"; color: root.col ? root.col.inkGhost : "transparent"; text: "┼" }
                    }
                }
            }

            // VERSO (LEFT PAGE) — houses flat `alt` swallowtail ribbon bookmark near left edge
            Item {
                id: versoPage
                anchors.left: parent.left
                anchors.right: spine.left
                anchors.top: parent.top
                anchors.bottom: parent.bottom

                // Flat swallowtail ribbon bookmark in `alt` cobalt fill
                Item {
                    id: ribbonHost
                    anchors.top: parent.top
                    anchors.bottom: parent.bottom
                    anchors.bottomMargin: 20   // token-lint: allow (ribbon bottom clearance)
                    anchors.left: parent.left
                    anchors.leftMargin: 20   // token-lint: allow (ribbon offset from left page edge)
                    width: 132   // token-lint: allow (flat ribbon bookmark width)
                    z: 4   // token-lint: allow (ribbon sits flat on top of left page)

                    Canvas {
                        id: ribbonShape
                        anchors.fill: parent
                        onPaint: {
                            if (!root.col) return;
                            Astro.paintRibbon(getContext("2d"), width, height, root.col.alt, root.col.frame);
                        }
                        Connections {
                            target: root
                            function onColChanged() { ribbonShape.requestPaint(); }
                        }
                    }

                    Column {
                        anchors.top: parent.top
                        anchors.left: parent.left
                        anchors.right: parent.right
                        anchors.topMargin: 14   // token-lint: allow (ribbon top inset)
                        anchors.leftMargin: 8   // token-lint: allow (ribbon side inset)
                        anchors.rightMargin: 8   // token-lint: allow (ribbon side inset)
                        spacing: 4   // token-lint: allow (ribbon menu item spacing)

                        BText {
                            anchors.horizontalCenter: parent.horizontalCenter
                            role: "mono"; size: "code"; weight: "bold"
                            color: root.col ? root.col.altInk : "transparent"
                            text: "❖ INDEX"
                        }
                        Rectangle {
                            width: parent.width
                            height: 1   // token-lint: allow (ribbon divider)
                            color: root.col ? Tokens.alpha(root.col.altInk, 0.28) : "transparent"   // token-lint: allow (subtle ink rule on alt ribbon)
                        }

                        Repeater {
                            model: root.chapters
                            Rectangle {
                                id: ribBtn
                                required property var modelData
                                readonly property bool selected: root.chapter === modelData.id
                                width: parent.width
                                height: 42   // token-lint: allow (ribbon menu item height)
                                radius: root.tk ? root.tk.radius.small : 0
                                color: selected ? (root.col ? root.col.well : "transparent") : "transparent"
                                border.width: selected ? 1 : 0   // token-lint: allow (active item outline)
                                border.color: root.col ? root.col.frame : "transparent"

                                Rectangle {
                                    visible: ribBtn.selected
                                    anchors.left: parent.left
                                    anchors.top: parent.top
                                    anchors.bottom: parent.bottom
                                    width: 3   // token-lint: allow (active accent rule)
                                    color: root.col ? root.col.accent : "transparent"
                                }

                                Column {
                                    anchors.verticalCenter: parent.verticalCenter
                                    anchors.left: parent.left
                                    anchors.leftMargin: 9   // token-lint: allow (ribbon text inset)
                                    spacing: 1   // token-lint: allow (tight chapter num/name spacing)
                                    BText {
                                        role: "mono"; size: "micro"; weight: "bold"
                                        color: root.col ? (ribBtn.selected ? root.col.accent : Tokens.alpha(root.col.altInk, 0.72)) : "transparent"   // token-lint: allow (muted label on alt)
                                        text: ribBtn.modelData.num
                                    }
                                    BText {
                                        role: "display"; size: "panelTitle"; weight: "regular"
                                        color: root.col ? (ribBtn.selected ? root.col.wellInk : root.col.altInk) : "transparent"
                                        text: ribBtn.modelData.name
                                    }
                                }

                                MouseArea {
                                    anchors.fill: parent
                                    cursorShape: Qt.PointingHandCursor
                                    onClicked: root.chapter = ribBtn.modelData.id
                                }
                            }
                        }
                    }
                }

                // Verso illuminated plate frame (to the right of the ribbon bookmark)
                Rectangle {
                    anchors.top: parent.top
                    anchors.bottom: parent.bottom
                    anchors.left: ribbonHost.right
                    anchors.right: parent.right
                    anchors.margins: 18   // token-lint: allow (page frame margin)
                    color: "transparent"
                    border.width: root.tk ? root.tk.border.hairline : 1
                    border.color: root.col ? root.col.line : "transparent"

                    Column {
                        anchors.fill: parent
                        anchors.margins: 16   // token-lint: allow (plate interior inset)
                        spacing: 10   // token-lint: allow (plate section spacing)

                        BText {
                            role: "display"; size: "panelTitle"; weight: "regular"
                            color: root.col ? root.col.ink : "transparent"
                            text: root.activeMeta.liber + " · " + root.activeMeta.name
                        }
                        BText {
                            role: "mono"; size: "micro"
                            color: root.col ? root.col.inkMuted : "transparent"
                            text: root.activeMeta.verso.toUpperCase()
                        }

                        // Chapter I: Live Astrolabe Plate
                        Loader {
                            id: plateLd
                            active: root.chapter === "aether"
                            visible: active
                            anchors.horizontalCenter: parent.horizontalCenter
                            sourceComponent: Astrolabe {
                                plateSize: Math.min(290, versoPage.width - 210)   // token-lint: allow (responsive codex plate size)
                                orbit: !!root.barState && root.barState.motion === "full"
                                onPicked: (a) => { if (a.closes) root.closeRequested(); }
                                contract: root.contracts ? root.contracts.network : null
                                networks: contract && contract.detail ? (contract.detail.networks ?? []) : []
                                activeSsid: contract && contract.detail ? (contract.detail.ssid ?? "") : ""
                                kind: contract && contract.detail ? (contract.detail.kind ?? "wifi") : "wifi"
                            }
                        }

                        // Chapter II: Live Bluetooth Binding Node Graph
                        Loader {
                            active: root.chapter === "familiars"
                            visible: active
                            width: parent.width
                            sourceComponent: BluetoothGraph {
                                width: parent.width
                                graphHeight: 270   // token-lint: allow (codex bluetooth graph height)
                                contract: root.contracts ? root.contracts.bluetooth : null
                                devices: contract && contract.detail ? (contract.detail.devices ?? []) : []
                            }
                        }

                        // Chapters III–VI summary plates
                        Rectangle {
                            visible: root.chapter !== "aether" && root.chapter !== "familiars"
                            width: parent.width
                            height: 240   // token-lint: allow (summary plate box height)
                            color: root.col ? root.col.ground : "transparent"
                            border.width: root.tk ? root.tk.border.hairline : 1
                            border.color: root.col ? root.col.line : "transparent"

                            BText {
                                anchors.centerIn: parent
                                width: parent.width - 32   // token-lint: allow (plate text wrap inset)
                                horizontalAlignment: Text.AlignHCenter
                                wrapMode: Text.Wrap
                                role: "mono"; size: "code"
                                color: root.col ? root.col.inkMuted : "transparent"
                                text: root.chapter === "resonance"
                                    ? "Harmonic Resonance · PipeWire audio streams synced with 07 SYS."
                                    : root.chapter === "illumination"
                                    ? "19-Token Semantic Palette · Obsidian (Dark) & Vellum (Light) parity."
                                    : root.chapter === "binding"
                                    ? "In-Flow Bar Binding · regions.mjs expandTiles() collapses decor spacer before shifting neighbors."
                                    : "Strict Fault Boundary · Rofi (Invoke), Polkit, hyprlock, Foot, and Neovim remain decoupled external daemons."
                            }
                        }
                    }
                }
            }

            // RECTO (RIGHT PAGE) — live inscriptions & actions for the active chapter
            Item {
                id: rectoPage
                anchors.left: spine.right
                anchors.right: parent.right
                anchors.top: parent.top
                anchors.bottom: parent.bottom

                Rectangle {
                    anchors.fill: parent
                    anchors.margins: 18   // token-lint: allow (page frame margin)
                    color: "transparent"
                    border.width: root.tk ? root.tk.border.hairline : 1
                    border.color: root.col ? root.col.line : "transparent"

                    Flickable {
                        anchors.fill: parent
                        anchors.margins: 16   // token-lint: allow (recto interior inset)
                        contentHeight: rectoCol.implicitHeight
                        clip: true

                        Column {
                            id: rectoCol
                            width: parent.width
                            spacing: 8   // token-lint: allow (recto row spacing)

                            BText {
                                role: "mono"; size: "code"; weight: "bold"
                                color: root.col ? root.col.accent : "transparent"
                                text: "§ " + root.activeMeta.head
                            }

                            // Active contract actions rendered as crisp codex inscriptions
                            Repeater {
                                model: {
                                    if (!root.contracts) return [];
                                    const c = root.chapter === "aether" ? root.contracts.network
                                        : root.chapter === "familiars" ? root.contracts.bluetooth
                                        : root.chapter === "resonance" ? root.contracts.volume
                                        : root.chapter === "illumination" ? root.contracts.theme
                                        : null;
                                    if (!c || !Array.isArray(c.actions)) return [];
                                    return c.actions.filter(a => !a.hidden);
                                }
                                Rectangle {
                                    id: actRow
                                    required property var modelData
                                    width: rectoCol.width
                                    height: 34   // token-lint: allow (inscription row height)
                                    color: root.col ? root.col.recess : "transparent"
                                    border.width: root.tk ? root.tk.border.hairline : 1
                                    border.color: root.col ? root.col.line : "transparent"

                                    BText {
                                        anchors.left: parent.left
                                        anchors.leftMargin: 10   // token-lint: allow (row text inset)
                                        anchors.verticalCenter: parent.verticalCenter
                                        role: "mono"; size: "code"; weight: "bold"
                                        color: root.col ? (actRow.modelData.enabled ? root.col.ink : root.col.inkGhost) : "transparent"
                                        text: actRow.modelData.label ?? actRow.modelData.id
                                    }

                                    MouseArea {
                                        anchors.fill: parent
                                        enabled: !!actRow.modelData.enabled
                                        cursorShape: enabled ? Qt.PointingHandCursor : Qt.ArrowCursor
                                        onClicked: {
                                            if (!root.contracts) return;
                                            const c = root.chapter === "aether" ? root.contracts.network
                                                : root.chapter === "familiars" ? root.contracts.bluetooth
                                                : root.chapter === "resonance" ? root.contracts.volume
                                                : root.chapter === "illumination" ? root.contracts.theme
                                                : null;
                                            if (c) c.invoke(actRow.modelData.id, actRow.modelData.arg ?? {});
                                        }
                                    }
                                }
                            }

                            // Static architectural ledger for Binding & Colophon chapters
                            Repeater {
                                model: root.chapter === "binding"
                                    ? [
                                        "Super + ,  →  Summon / Dismiss Codex (qs ipc call shellf codex)",
                                        "Super + Space  →  Invoke Rofi (standalone invoke.sh + optional magic flash)",
                                        "Super + /  →  Keybind Cheatsheet",
                                        "Bar Edge  →  " + (root.barState ? root.barState.edge : "top")
                                      ]
                                    : root.chapter === "colophon"
                                    ? [
                                        "Rofi (Invoke)  ·  DECOUPLED external daemon",
                                        "Polkit Agent  ·  DECOUPLED external daemon",
                                        "hyprlock / swayidle  ·  DECOUPLED external daemon",
                                        "Foot + Neovim  ·  Synced 19-token semantic palette"
                                      ]
                                    : []
                                Rectangle {
                                    required property string modelData
                                    width: rectoCol.width
                                    height: 34   // token-lint: allow (ledger row height)
                                    color: root.col ? root.col.recess : "transparent"
                                    border.width: root.tk ? root.tk.border.hairline : 1
                                    border.color: root.col ? root.col.line : "transparent"

                                    BText {
                                        anchors.left: parent.left
                                        anchors.leftMargin: 10   // token-lint: allow (ledger text inset)
                                        anchors.verticalCenter: parent.verticalCenter
                                        role: "mono"; size: "code"
                                        color: root.col ? root.col.ink : "transparent"
                                        text: modelData
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
