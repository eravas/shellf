pragma ComponentBehavior: Bound

import QtQuick
import "astrolabe.mjs" as Astro
import "soundProse.mjs" as Sound

// The two-page Codex, the clock tile's expansion: on the left page the `alt` ribbon index, the chapter's words and its
// controls; on the right its live plate. Pure QtQuick + Tokens (zero shaders).
Item {
    id: root

    property var contracts: null
    property var barState: null
    property string chapter: "almanac"
    signal closeRequested()

    readonly property var tk: Tokens.ok ? Tokens.t : null
    readonly property var col: tk ? tk.color : null
    // intro and ledger: the left page; plate: the caption of the live plate on the right one.
    readonly property var chapters: [
        { id: "almanac", num: "I", name: "Almanac", head: "DAYS & MONTHS", plate: "Last month and next",
            intro: "The month at hand; on the facing page, the one before and the one after." },
        { id: "aether", num: "II", name: "Aether", head: "AETHER & PLANISPHERE", plate: "Live astrolabe planisphere",
            intro: "A celestial planisphere of the networks in reach. The stronger the signal, the closer a star sits to the centre. Tab goes from star to star, Enter connects." },
        { id: "familiars", num: "III", name: "Familiars", head: "VOLVELLE OF FAMILIARS", plate: "Live manuscript volvelle",
            intro: "A layered volvelle of the bound devices: a fixed ring with a sector each, and a turning disc whose window shows the chosen one's charge. Tab turns the disc, Enter connects or disconnects." },
        { id: "resonance", num: "IV", name: "Resonance", head: "HARMONIC RESONANCE", plate: "Live quadrant",
            intro: "" },   // written as prose (soundProse.mjs)
        { id: "illumination", num: "V", name: "Illumination", head: "INK, VELLUM & PLATES", plate: "Colour roles in use",
            intro: "The colour roles everything here is drawn with, in the scheme now in use, and the wallpaper. Other programs follow the same palette." },
        { id: "binding", num: "VI", name: "Binding", head: "FOLIO BINDING & EDGE", plate: "The bar, to scale",
            intro: "How the bar is laid out on this screen now. A tile that opens takes the decor's room first, then pushes its neighbours.",
            ledger: [
                "Super + ,  →  This Codex, where you left it",
                "Super + Space  →  Invoke (Rofi)",
                "Super + /  →  Keybind cheat sheet",
                "Bar edge  →  " + (barState ? barState.edge : "top"),
            ] },
        { id: "colophon", num: "VII", name: "Colophon", head: "COLOPHON & DAEMONS", plate: "Specification, from the tokens in use",
            intro: "What this book is set in, and the programs that work without it.",
            ledger: [
                "Rofi (Invoke)  ·  DECOUPLED external daemon",
                "Polkit Agent  ·  DECOUPLED external daemon",
                "hyprlock / swayidle  ·  DECOUPLED external daemon",
                "Foot + Neovim  ·  Synced 21-token semantic palette",
            ] },
    ]
    property var barInfo: null   // () => the focused screen's bar, for Liber VI (BarPlate.qml)
    readonly property var activeMeta: {
        for (let i = 0; i < chapters.length; i++) {
            if (chapters[i].id === chapter) return chapters[i];
        }
        return chapters[0];
    }

    readonly property string star: plateLd.item ? plateLd.item["selected"] ?? "" : ""
    // The round plates (chapters II and III) from the keyboard (CodexPanel.qml): false when there
    // is no such plate, or nothing on it.
    function stepStar(delta) { return plateLd.item && plateLd.item["step"] ? plateLd.item["step"](delta, true) : false; }
    function pickStar() { return plateLd.item && plateLd.item["activate"] ? plateLd.item["activate"]() : false; }

    // A chapter written as prose takes the keys first (letters are typing there).
    readonly property var prose: proseLd.item ? proseLd.item["info"] : null
    function proseKey(e) { return proseLd.item ? proseLd.item["key"](e) : false; }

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
        radius: root.tk ? root.tk.radius.plate : 0
        border.width: root.tk ? root.tk.border.plate : 1
        border.color: root.col ? root.col.frame : "transparent"

        // Top running header (printed book style)
        Rectangle {
            id: runningHead
            anchors.top: parent.top
            anchors.left: parent.left
            anchors.right: parent.right
            height: 36   // token-lint: allow (codex running header height)
            topLeftRadius: root.tk ? root.tk.radius.plate : 0
            topRightRadius: topLeftRadius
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
                BText { role: "mono"; size: "code"; weight: "bold"; color: root.col ? root.col.inkMuted : "transparent"; text: "CODEX SHELLF · LIBER " + root.activeMeta.num }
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
            bottomLeftRadius: root.tk ? root.tk.radius.plate : 0
            bottomRightRadius: bottomLeftRadius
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
                text: `f. 0${root.chapters.indexOf(root.activeMeta) + 1}v`
            }
            BText {
                anchors.centerIn: parent
                role: "mono"; size: "micro"
                color: root.col ? root.col.inkGhost : "transparent"
                text: "STITCHED FOLIO · GRIMOIRE"
            }
            BText {
                anchors.right: parent.right
                anchors.rightMargin: 22   // token-lint: allow (footer inset)
                anchors.verticalCenter: parent.verticalCenter
                role: "mono"; size: "micro"
                color: root.col ? root.col.inkGhost : "transparent"
                text: `f. 0${root.chapters.indexOf(root.activeMeta) + 1}r`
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

            // VERSO (LEFT PAGE): the ribbon index, the chapter's words and its controls
            Item {
                id: versoPage
                anchors.left: parent.left
                anchors.right: spine.left
                anchors.top: parent.top
                anchors.bottom: parent.bottom

                // Flat swallowtail ribbon bookmark in `alt`, as long as its index
                Canvas {
                    id: ribbon
                    readonly property real notch: 22   // token-lint: allow (Astro.paintRibbon's tail)
                    x: 20   // token-lint: allow (ribbon offset from left page edge)
                    width: 132   // token-lint: allow (flat ribbon bookmark width)
                    height: index.y + index.implicitHeight + notch + 14   // token-lint: allow (room above the tail)
                    onPaint: if (root.col) Astro.paintRibbon(getContext("2d"), width, height, root.col.alt, root.col.alt)
                    Connections {
                        target: root
                        function onColChanged() { ribbon.requestPaint(); }
                    }

                    Column {
                        id: index
                        x: 8   // token-lint: allow (ribbon side inset)
                        y: 14   // token-lint: allow (ribbon top inset)
                        width: parent.width - x - x
                        spacing: 4   // token-lint: allow (ribbon menu item spacing)

                        BText {
                            leftPadding: 7   // token-lint: allow (in line with the entries)
                            bottomPadding: 4   // token-lint: allow (above the rule)
                            role: "mono"; size: "code"; weight: "medium"
                            color: root.col ? Tokens.alpha(root.col.altInk, 0.72) : "transparent"   // token-lint: allow (muted label on alt)
                            text: "LIBRI · INDEX"
                        }
                        Rectangle {
                            width: parent.width
                            height: 1
                            color: root.col ? Tokens.alpha(root.col.altInk, 0.28) : "transparent"   // token-lint: allow (subtle ink rule on alt ribbon)
                        }
                        Repeater {
                            model: root.chapters
                            Rectangle {
                                id: ribBtn
                                required property var modelData
                                readonly property bool selected: root.chapter === modelData.id
                                width: index.width
                                height: 25   // token-lint: allow (ribbon menu item height)
                                radius: root.tk ? root.tk.radius.small : 0
                                color: selected && root.col ? root.col.well : "transparent"
                                border.width: selected ? 1 : 0
                                border.color: root.col ? root.col.accent : "transparent"
                                BText {
                                    anchors.verticalCenter: parent.verticalCenter
                                    x: 7   // token-lint: allow (ribbon text inset)
                                    role: "mono"; size: "code"; weight: "bold"
                                    color: root.col ? (ribBtn.selected ? root.col.wellInk : root.col.altInk) : "transparent"
                                    text: `${ribBtn.modelData.num} ${ribBtn.modelData.name}`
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

                Flickable {
                    anchors { left: ribbon.right; right: parent.right; top: parent.top; bottom: parent.bottom; margins: 20 }   // token-lint: allow (page margin)
                    contentHeight: words.implicitHeight
                    clip: true
                    boundsBehavior: Flickable.StopAtBounds

                    Column {
                        id: words
                        width: parent.width
                        spacing: 6   // token-lint: allow (verso row spacing)

                        BText {
                            role: "display"; size: "dialogTitle"; weight: "regular"
                            color: root.col ? root.col.ink : "transparent"
                            text: `Liber ${root.activeMeta.num} · ${root.activeMeta.name}`
                        }
                        BText {
                            visible: text !== ""
                            width: parent.width
                            bottomPadding: 8   // token-lint: allow (before the controls)
                            wrapMode: Text.Wrap
                            role: "ui"; size: "cardSummary"; weight: "regular"
                            lineHeight: 1.3   // token-lint: allow (reading text)
                            color: root.col ? root.col.inkMuted : "transparent"
                            text: root.activeMeta.intro
                        }

                        Loader {
                            active: root.chapter === "almanac" && root.col !== null
                            visible: active
                            width: words.width
                            sourceComponent: Calendar {
                                iso: root.isoDate
                                colors: root.calColors
                                rowHeight: root.tk ? root.tk.space.codex.monthRow : 0
                            }
                        }

                        Loader {
                            id: proseLd
                            active: root.chapter === "resonance" && root.contracts !== null && root.col !== null
                            visible: active
                            width: words.width
                            sourceComponent: ProsePage {
                                topPadding: 8   // token-lint: allow (under the title)
                                contracts: root.contracts
                                paragraphs: Sound.soundPage(root.contracts.volume, root.contracts.microphone)
                                onPicked: (a) => { if (a.closes) root.closeRequested(); }
                            }
                        }

                        // The chapter's contract actions; what is on now (connected, current) is sunk.
                        ActionRows {
                            contract: root.chapterContract
                            // Light and Dark are each listed: a switch between them says nothing more.
                            actions: proseLd.active ? [] : root.rowsOf(contract).filter(a => !(root.chapter === "illumination" && a.id === "toggle"))
                        }
                        BText {
                            visible: wallpapers.visible
                            topPadding: 8   // token-lint: allow (a new part of the page)
                            role: "mono"; size: "code"; weight: "medium"
                            color: root.col ? root.col.inkMuted : "transparent"
                            // With nothing to choose from, why.
                            text: !wallpapers.contract ? "" : wallpapers.contract.state === "ok" ? "WALLPAPER"
                                : `WALLPAPER · ${wallpapers.contract.state === "empty" ? `no pictures in ${wallpapers.contract.detail.dir}` : wallpapers.contract.detail.error || wallpapers.contract.label}`
                            width: words.width
                            wrapMode: Text.Wrap
                            textFormat: Text.PlainText
                        }
                        ActionRows {
                            id: wallpapers
                            visible: root.chapter === "illumination" && contract !== null
                            contract: root.contracts ? root.contracts.wallpaper ?? null : null
                            actions: visible ? root.rowsOf(contract) : []
                        }
                        // Chapters without a contract: static lines
                        Repeater {
                            model: root.activeMeta.ledger ?? []
                            Rectangle {
                                id: ledgerRow
                                required property string modelData
                                width: words.width
                                height: 32   // token-lint: allow (ledger row height)
                                radius: root.tk ? root.tk.radius.small : 0
                                color: root.col ? root.col.recess : "transparent"
                                border.width: root.tk ? root.tk.border.hairline : 1
                                border.color: root.col ? root.col.line : "transparent"
                                BText {
                                    anchors { left: parent.left; right: parent.right; leftMargin: 10; rightMargin: 10; verticalCenter: parent.verticalCenter }   // token-lint: allow (ledger text inset)
                                    elide: Text.ElideRight
                                    role: "mono"; size: "code"
                                    color: root.col ? root.col.ink : "transparent"
                                    text: ledgerRow.modelData
                                }
                            }
                        }
                    }
                }
            }

            // RECTO (RIGHT PAGE): the chapter's live plate
            Item {
                id: rectoPage
                anchors.left: spine.right
                anchors.right: parent.right
                anchors.top: parent.top
                anchors.bottom: parent.bottom

                BText {
                    id: plateCaption
                    x: 20   // token-lint: allow (page margin)
                    y: 20   // token-lint: allow (page margin)
                    role: "mono"; size: "code"; weight: "medium"
                    color: root.col ? root.col.inkMuted : "transparent"
                    text: root.activeMeta.plate.toUpperCase()
                }
                Flickable {
                    id: plateArea
                    anchors { left: parent.left; right: parent.right; top: plateCaption.bottom; bottom: parent.bottom; margins: 20; topMargin: 10 }   // token-lint: allow (page margin, caption gap)
                    contentHeight: plateLd.height
                    clip: true
                    boundsBehavior: Flickable.StopAtBounds
                    // A round plate fills the page up to a size that still reads as a plate.
                    readonly property real disc: Math.max(0, Math.min(width, height - 24, 460))   // token-lint: allow (room for a caption; largest plate)

                    Loader {
                        id: plateLd
                        x: round ? Math.round((plateArea.width - width) / 2) : 0   // token-lint: allow (centred)
                        readonly property bool round: ["aether", "familiars", "resonance"].includes(root.chapter)
                        width: round ? implicitWidth : plateArea.width
                        active: root.chapterContract !== null || root.chapter === "almanac" || root.chapter === "binding" || root.chapter === "colophon"
                        sourceComponent: root.chapter === "almanac" ? almanacPlate
                            : root.chapter === "aether" ? aetherPlate
                            : root.chapter === "familiars" ? (root.hasFamiliars ? familiarsPlate : emptyPlate)
                            : root.chapter === "resonance" ? resonancePlate
                            : root.chapter === "illumination" ? illuminationPlate
                            : root.chapter === "binding" ? bindingPlate : colophonPlate
                    }
                }
            }
        }
    }

    function rowsOf(c) { return c && Array.isArray(c.actions) ? c.actions.filter(a => !a.hidden) : []; }
    component ActionRows: Column {
        id: rows
        property var contract: null
        property var actions: []
        width: parent.width
        spacing: parent.spacing
        Repeater {
            model: rows.actions
            Rectangle {
                id: actRow
                required property var modelData
                readonly property string hitRole: `do:${modelData.id}${modelData.arg !== undefined ? " " + JSON.stringify(modelData.arg) : ""}`
                readonly property bool on: modelData.id === "disconnect" || modelData.reason === "current"
                width: rows.width
                height: 32   // token-lint: allow (inscription row height)
                radius: root.tk ? root.tk.radius.small : 0
                color: !root.col ? "transparent" : on ? root.col.well : root.col.recess
                border.width: root.tk ? root.tk.border.hairline : 1
                border.color: !root.col ? "transparent" : on ? root.col.accent : root.col.line
                BText {
                    anchors { left: parent.left; right: parent.right; leftMargin: 10; rightMargin: 10; verticalCenter: parent.verticalCenter }   // token-lint: allow (row text inset)
                    elide: Text.ElideRight
                    textFormat: Text.PlainText
                    role: "mono"; size: "code"; weight: "bold"
                    color: !root.col ? "transparent" : actRow.on ? root.col.wellInk : actRow.modelData.enabled ? root.col.ink : root.col.inkGhost
                    text: actRow.modelData.label ?? actRow.modelData.id
                }
                MouseArea {
                    anchors.fill: parent
                    enabled: !!actRow.modelData.enabled
                    cursorShape: enabled ? Qt.PointingHandCursor : Qt.ArrowCursor
                    onClicked: {
                        const a = actRow.modelData;
                        if (rows.contract && rows.contract.invoke(a.id, a.arg ?? {}) && a.closes) root.closeRequested();
                    }
                }
            }
        }
    }

    readonly property var chapterContract: {
        if (!contracts) return null;
        const c = { aether: contracts.network, familiars: contracts.bluetooth, resonance: contracts.volume, illumination: contracts.theme }[chapter];
        return c ?? null;
    }
    readonly property var chapterDetail: chapterContract ? chapterContract.detail ?? ({}) : ({})
    readonly property bool hasFamiliars: Array.isArray(chapterDetail.devices)   // an adapter, even if it is off or has nothing paired
    readonly property bool moving: !!barState && barState.motion === "full"

    readonly property string isoDate: contracts && contracts.clock ? contracts.clock.detail.isoDate ?? "" : ""
    readonly property var calColors: col ? { ink: col.ink, sub: col.inkMuted, current: col.well, currentInk: col.wellInk } : null

    Component {
        id: almanacPlate
        AlmanacPlate { iso: root.isoDate; colors: root.calColors }
    }
    Component {
        id: aetherPlate
        Astrolabe {
            plateSize: plateArea.disc
            orbit: root.moving
            onPicked: (a) => { if (a.closes) root.closeRequested(); }
            contract: root.chapterContract
            networks: root.chapterDetail.networks ?? []
            activeSsid: root.chapterDetail.ssid ?? ""
            kind: root.chapterDetail.kind ?? "wifi"
        }
    }
    Component {
        id: familiarsPlate
        BluetoothVolvelle {
            plateSize: plateArea.disc
            still: !root.moving
            onPicked: (a) => { if (a.closes) root.closeRequested(); }
            contract: root.chapterContract
            devices: root.chapterDetail.devices ?? []
        }
    }
    Component {
        id: emptyPlate
        BText {
            role: "ui"; size: "cardSummary"; weight: "regular"
            color: root.col ? root.col.inkMuted : "transparent"
            text: "No Bluetooth adapter."
        }
    }
    Component {
        id: resonancePlate
        Quadrant { plateSize: plateArea.disc; contracts: root.contracts }
    }
    Component { id: illuminationPlate; PalettePlate {} }
    Component {
        id: bindingPlate
        BarPlate { info: root.barInfo ? root.barInfo() : null }
    }
    Component { id: colophonPlate; ColophonPlate {} }
}
