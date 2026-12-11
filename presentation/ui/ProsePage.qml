pragma ComponentBehavior: Bound

import QtQuick
import "prose.mjs" as P

// A Codex page whose words are its controls (prose.mjs has the rules and the keyboard). Words that do
// something are in the accent and underlined (a one-colour palette makes the accent the ink); what is
// typed, chosen or under the pointer is highlighted: the other scheme's surface with its ink, so it
// reads in both. While one word is being changed the others lose the accent and the line. By pointer:
// a click uses a word, a level is also dragged sideways or scrolled.
Column {
    id: root
    property var paragraphs: []
    property var contracts: null    // by name
    signal picked(var action)
    signal reached(real top, real height)   // a word was chosen, there

    property var now: P.START
    readonly property var words: P.wordsOf(paragraphs)
    onWordsChanged: now = P.settle(now, words)

    readonly property var tk: Tokens.ok ? Tokens.t : null
    readonly property var col: tk ? tk.color : null
    readonly property var sp: tk ? tk.space.prose ?? null : null
    property string hovered: ""
    // What the chosen word points at on the page's plate (a network, a device).
    readonly property string star: words.find(w => w.id === now.at)?.star ?? ""
    function restart() { now = P.START; hovered = ""; }

    function run(r) {
        const c = contracts ? contracts[r.word.c] : null;
        if (!c) return;
        if (r.go) {
            const a = r.word.act;
            if (a && c.invoke(a.id, a.arg ?? {}) && a.closes) picked(a);
        } else if (r.set !== undefined) c.invoke("set", { percent: r.set });
        else {
            const a = (c.actions ?? []).find(x => x.role === (r.step > 0 ? "up" : "down") && x.enabled);
            if (a) c.invoke(a.id, a.arg);
        }
    }
    function apply(out) {
        if (!out) return false;
        now = out.s;
        if (out.run) run(out.run);
        return true;
    }
    // A key event (CodexPanel.qml): false when the page has no use for it.
    function key(e) {
        const name = ({ [Qt.Key_Return]: "Enter", [Qt.Key_Enter]: "Enter", [Qt.Key_Escape]: "Escape", [Qt.Key_Tab]: "Tab", [Qt.Key_Backtab]: "Backtab",
            [Qt.Key_Backspace]: "Back", [Qt.Key_Up]: "Up", [Qt.Key_Down]: "Down", [Qt.Key_Left]: "Left", [Qt.Key_Right]: "Right" })[e.key] ?? "";
        const bare = !(e.modifiers & (Qt.ControlModifier | Qt.AltModifier | Qt.MetaModifier));
        const text = name === "" && bare && e.text.length > 0 && e.text >= " " && e.key !== Qt.Key_Delete ? e.text : "";
        return apply(P.press(now, name, text, words));
    }
    function click(id) {   // what Enter would do once it is chosen
        const within = P.live(now, words).some(w => w.id === id);
        now = Object.assign({}, within ? now : P.START, { typed: "", at: id });
        apply(P.press(now, "Enter", "", words));
    }
    // For the dump: what can be typed, and how far that is.
    readonly property var info: ({ typed: now.typed, at: now.at, inside: now.inside, entry: now.entry, words: P.live(now, words).map(w => ({ id: w.id, text: w.text })) })

    spacing: sp ? sp.gap : 0

    // Running text in which some words are controls.
    component Line: Flow {
        id: line
        property var units: []
        FontMetrics { id: space; font: probe.font }
        BText { id: probe; visible: false; role: "ui"; size: "prose"; weight: "regular" }
        Repeater {
            // By number: a level that changes must not rebuild the word it is being dragged by.
            model: line.units.length
            Row {
                id: unit
                required property int index
                readonly property var u: line.units[index] ?? ({ segs: [], gap: false, gapIn: "" })
                Repeater {
                    model: unit.u.segs.length
                    Item {
                        id: seg
                        required property int index
                        readonly property var g: unit.u.segs[index] ?? ({ text: "", word: "", from: 0 })
                        readonly property string hitRole: g.word !== "" ? `word:${g.word}` : ""
                        readonly property var word: g.word === "" ? null : P.live(root.now, root.words).find(w => w.id === g.word) ?? root.words.find(w => w.id === g.word) ?? null
                        readonly property bool entered: g.word !== "" && root.now.inside === g.word
                        readonly property string said: entered && root.now.entry !== "" ? root.now.entry : g.text
                        readonly property int reach: !word ? 0 : root.hovered === g.word ? word.text.length : P.lit(root.now, word, root.words)
                        // Inside a word the others are only text to the keyboard, and look it.
                        readonly property bool usable: word !== null && (root.now.inside === "" || entered || !root.words.includes(word))
                        // The space after it belongs to the highlight only inside a word of several.
                        readonly property bool onward: unit.u.gapIn !== "" && unit.u.gapIn === g.word && index === unit.u.segs.length - 1 && reach > g.from + g.text.length
                        readonly property bool chosen: g.word !== "" && g.from === 0 && root.now.at === g.word
                        onChosenChanged: if (chosen) root.reached(mapToItem(root, 0, 0).y, height)
                        width: base.implicitWidth + (index === unit.u.segs.length - 1 && unit.u.gap ? space.advanceWidth(" ") : 0)
                        height: base.implicitHeight

                        BText {
                            id: base
                            role: "ui"; size: "prose"; weight: "regular"
                            textFormat: Text.PlainText
                            color: !root.col ? "transparent" : seg.usable ? root.col.accent : root.col.ink
                            text: seg.said
                        }
                        Rectangle {   // not font.underline: that would stop at each space inside a word of several
                            visible: seg.usable
                            y: Math.round(base.baselineOffset + space.underlinePosition)
                            width: unit.u.gapIn === seg.g.word && seg.index === unit.u.segs.length - 1 ? seg.width : base.implicitWidth
                            height: root.tk ? root.tk.border.hairline : 0
                            color: base.color
                        }
                        Rectangle {
                            visible: lit.text !== ""
                            width: seg.onward ? seg.width : lit.implicitWidth
                            height: seg.height
                            color: root.tk ? root.tk.inverse.surface : "transparent"
                        }
                        BText {   // the highlighted letters, over the same ones
                            id: lit
                            role: "ui"; size: "prose"; weight: "regular"
                            textFormat: Text.PlainText
                            color: root.tk ? root.tk.inverse.ink : "transparent"
                            text: seg.entered ? seg.said : seg.said.slice(0, Math.max(0, seg.reach - seg.g.from))
                        }
                        MouseArea {
                            anchors.fill: parent
                            enabled: seg.g.word !== ""
                            hoverEnabled: true
                            preventStealing: true
                            readonly property bool level: seg.word !== null && seg.word.kind === "level"
                            property real from: 0
                            property int was: 0
                            property bool dragged: false
                            cursorShape: !enabled ? Qt.ArrowCursor : level ? Qt.SizeHorCursor : Qt.PointingHandCursor
                            onContainsMouseChanged: if (containsMouse) root.hovered = seg.g.word; else if (root.hovered === seg.g.word) root.hovered = ""
                            onPressed: (m) => { from = mapToItem(root, m.x, 0).x; was = Number(seg.g.text); dragged = false; }
                            onPositionChanged: (m) => {
                                if (!pressed || !level || !root.sp) return;
                                const by = Math.round((mapToItem(root, m.x, 0).x - from) / root.sp.drag);
                                if (by === 0 && !dragged) return;
                                dragged = true;
                                const to = Math.max(0, Math.min(seg.word.hi, was + by));
                                if (to !== Number(seg.g.text)) root.run({ word: seg.word, set: to });
                            }
                            onClicked: if (!dragged) root.click(seg.g.word)
                            onWheel: (w) => { if (level) root.run({ word: seg.word, step: w.angleDelta.y > 0 ? 1 : -1 }); else w.accepted = false; }
                        }
                    }
                }
            }
        }
    }

    Repeater {
        model: root.paragraphs.length
        Column {
            id: para
            required property int index
            readonly property var p: root.paragraphs[index] ?? ({ rubric: "", parts: [] })
            // An entered choice of this paragraph: what it could be, one to a line.
            readonly property var open: p.parts.find(x => x.kind === "choice" && x.id === root.now.inside) ?? null
            width: root.width
            spacing: root.sp ? root.sp.line : 0
            BText {
                role: "mono"; size: "code"; weight: "bold"
                color: root.col ? root.col.inkMuted : "transparent"
                text: para.p.rubric.toUpperCase()
            }
            Line { width: parent.width; units: P.units(para.p.parts) }
            Repeater {
                model: para.open ? para.open.options : []
                Line {
                    required property var modelData
                    x: root.sp ? root.sp.indent : 0
                    width: para.width - x
                    units: P.units(["or ", modelData])
                }
            }
        }
    }
    BText {
        width: root.width
        visible: text !== ""
        wrapMode: Text.Wrap
        role: "mono"; size: "code"; weight: "medium"
        color: root.col ? root.col.inkMuted : "transparent"
        text: P.hint(root.now, root.words)
    }
}
