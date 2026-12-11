pragma ComponentBehavior: Bound

import QtQuick
import "astrolabe.mjs" as Astro
import "calendar.mjs" as Cal
import "soundProse.mjs" as Sound
import "codexProse.mjs" as Prose

// The two-page Codex, the clock tile's expansion: on the left page the `alt` ribbon index, the chapter in
// prose whose words are its controls; on the right its live plate. Pure QtQuick + Tokens (zero shaders).
Item {
    id: root

    property var contracts: null
    property var barState: null
    property string chapter: "almanac"
    signal closeRequested()

    readonly property var tk: Tokens.ok ? Tokens.t : null
    readonly property var col: tk ? tk.color : null
    // plate: the caption of the live plate on the right page. The left one is written by `paragraphs`.
    readonly property var chapters: [
        { id: "almanac", num: "I", name: "Almanac", head: "DAYS & MONTHS", plate: "Last month and next" },
        { id: "aether", num: "II", name: "Aether", head: "AETHER & PLANISPHERE", plate: "Live astrolabe planisphere" },
        { id: "familiars", num: "III", name: "Familiars", head: "VOLVELLE OF FAMILIARS", plate: "Live manuscript volvelle" },
        { id: "resonance", num: "IV", name: "Resonance", head: "HARMONIC RESONANCE", plate: "Live quadrant" },
        { id: "illumination", num: "V", name: "Illumination", head: "INK, VELLUM & PLATES", plate: "Colour roles in use" },
        { id: "binding", num: "VI", name: "Binding", head: "FOLIO BINDING & EDGE", plate: "The bar, to scale" },
        { id: "colophon", num: "VII", name: "Colophon", head: "COLOPHON & DAEMONS", plate: "Specification, from the tokens in use" },
    ]
    readonly property var paragraphs: {
        const c = contracts;
        if (!c || !tk) return [];
        if (chapter === "almanac") return Prose.almanacPage(isoDate, longDate);
        if (chapter === "aether") return Prose.networkPage(c.network);
        if (chapter === "familiars") return Prose.bluetoothPage(c.bluetooth);
        if (chapter === "resonance") return Sound.soundPage(c.volume, c.microphone);
        if (chapter === "illumination") return Prose.illuminationPage(c.theme, c.wallpaper);
        if (chapter === "binding") return Prose.bindingPage(c.bar);
        return Prose.colophonPage({ display: Tokens.family("display"), ui: tk.type.family.ui, mono: tk.type.family.mono });
    }
    property var barInfo: null   // () => the focused screen's bar, for Liber VI (BarPlate.qml)
    readonly property var activeMeta: {
        for (let i = 0; i < chapters.length; i++) {
            if (chapters[i].id === chapter) return chapters[i];
        }
        return chapters[0];
    }

    readonly property string star: plateLd.item ? plateLd.item["selected"] ?? "" : ""
    // The chosen word's star is the one selected on the round plate (chapters II and III).
    Binding {
        target: plateLd.item
        property: "selected"
        value: prosePage.star
        when: plateLd.round && plateLd.item !== null && root.chapter !== "resonance" && "selected" in plateLd.item
        restoreMode: Binding.RestoreNone
    }

    // The page takes the keys first (letters are typing there).
    readonly property var prose: prosePage.info
    function proseKey(e) { return prosePage.key(e); }

    // Scan while the plate is shown, as the popover does: without it only known networks are listed.
    property bool scanning: false
    function scan(on) {
        const c = contracts ? contracts.network : null;
        if (!c || on === scanning) return;
        const a = c.actions.find(x => x.role === (on ? "open" : "dismiss") && x.enabled);
        if (a) c.invoke(a.id, a.arg);
        scanning = on && !!a;
    }
    onChapterChanged: { scan(chapter === "aether"); prosePage.restart(); verso.contentY = 0; }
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

            // VERSO (LEFT PAGE): the ribbon index and the chapter's prose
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
                    id: verso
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
                        ProsePage {
                            id: prosePage
                            width: parent.width
                            topPadding: 8   // token-lint: allow (under the title)
                            contracts: root.contracts
                            paragraphs: root.paragraphs
                            onPicked: (a) => { if (a.closes) root.closeRequested(); }
                            // A word chosen out of sight is brought into it.
                            onReached: (top, height) => {
                                const at = prosePage.y + top;
                                if (at < verso.contentY) verso.contentY = at;
                                else if (at + height > verso.contentY + verso.height) verso.contentY = at + height - verso.height;
                            }
                        }

                        Loader {
                            active: root.chapter === "almanac" && root.col !== null
                            visible: active
                            width: words.width
                            sourceComponent: Calendar {
                                iso: root.isoDate
                                showDate: false   // the prose says it
                                topPadding: 14   // token-lint: allow (a new part of the page)
                                colors: root.calColors
                                rowHeight: root.tk ? root.tk.space.codex.monthRow : 0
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

    readonly property var chapterContract: {
        if (!contracts) return null;
        const c = { aether: contracts.network, familiars: contracts.bluetooth, resonance: contracts.volume, illumination: contracts.theme }[chapter];
        return c ?? null;
    }
    readonly property var chapterDetail: chapterContract ? chapterContract.detail ?? ({}) : ({})
    readonly property bool hasFamiliars: Array.isArray(chapterDetail.devices)   // an adapter, even if it is off or has nothing paired
    readonly property bool moving: !!barState && barState.motion === "full"

    readonly property string isoDate: contracts && contracts.clock ? contracts.clock.detail.isoDate ?? "" : ""
    readonly property string longDate: {
        const d = Cal.parseIso(isoDate);
        return d ? new Date(d.year, d.month - 1, d.day).toLocaleDateString(Qt.locale(), Locale.LongFormat) : "";
    }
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
