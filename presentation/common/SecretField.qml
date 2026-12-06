import QtQuick

// The host's text field, drawn over a slot that the view places and sizes (Stage 10d: the
// polkit dialog, storage unlock and the lock; QueryField, without secrecy, for the launcher).
// The view never holds the text: it draws the slot's background and border, gives style
// values (`secretStyle`) and reads only the host's `ui` (empty, focused). The host owns the
// echo mode, clearing, Enter (submitted) and Esc (escaped, or clear with clearOnEsc).
// Threat model: skins are trusted code in the same process; this keeps a view from getting
// the text by mistake through its API. A view that walks the item tree can still find it.
//
// The field is a child of the host's overlay (`parent`), not of the slot, and follows the
// slot's place, size, visibility and opacity, through every ancestor up to the window.
//   style: { color, font, padX, selectionColor, top } (all optional: font is a Qt.font(),
//          defaults from the palette and the application font; top: align the text to the
//          slot's top instead of centring it)
TextInput {
    id: f
    property Item slot: null
    property var style: ({})
    property bool secret: true
    property bool clearOnEsc: false
    signal submitted()
    signal escaped()
    signal tabbed(bool forward)
    signal capsSeen(bool on)          // a letter typed: Caps Lock state from its case and Shift
    signal capsKey()                  // Caps Lock itself was pressed
    signal pressedKey(var event)      // every key first; the host may accept it (launcher moves)
    readonly property bool empty: length === 0

    function take() { const t = text; text = ""; return t; }

    visible: slot !== null && slotShown
    property bool slotShown: false
    echoMode: secret ? TextInput.Password : TextInput.Normal
    inputMethodHints: secret ? (Qt.ImhSensitiveData | Qt.ImhNoPredictiveText) : Qt.ImhNone
    verticalAlignment: style.top ? TextInput.AlignTop : TextInput.AlignVCenter
    clip: true
    color: style.color ?? palette.text
    selectionColor: style.selectionColor ?? palette.highlight
    readonly property font baseFont: ({})   // the application's default font
    font: style.font ?? baseFont
    leftPadding: style.padX ?? 0
    rightPadding: style.padX ?? 0

    Keys.onPressed: (e) => {
        f.pressedKey(e);
        if (e.accepted) return;
        if (e.key === Qt.Key_Return || e.key === Qt.Key_Enter) { f.submitted(); e.accepted = true; }
        else if (e.key === Qt.Key_Escape) { if (f.clearOnEsc) f.text = ""; else f.escaped(); e.accepted = true; }
        else if (e.key === Qt.Key_Tab) { f.tabbed(true); e.accepted = true; }
        else if (e.key === Qt.Key_Backtab) { f.tabbed(false); e.accepted = true; }
        else if (e.key === Qt.Key_CapsLock) f.capsKey();
        else if (!(e.modifiers & (Qt.ControlModifier | Qt.AltModifier | Qt.MetaModifier))
            && e.text.length === 1 && e.text.toLowerCase() !== e.text.toUpperCase())
            f.capsSeen((e.text !== e.text.toLowerCase()) !== !!(e.modifiers & Qt.ShiftModifier));
    }

    // Follow the slot: its geometry in our parent's coordinates, and its effective
    // visibility and opacity. Every ancestor's move or resize moves the slot too.
    property var watched: []
    onSlotChanged: rewatch()
    onParentChanged: place()
    Component.onCompleted: rewatch()
    Component.onDestruction: unwatch()
    function unwatch() {
        for (const w of watched) {
            try {
                for (const s of [w.xChanged, w.yChanged, w.widthChanged, w.heightChanged, w.visibleChanged, w.opacityChanged]) s.disconnect(f.place);
            } catch (e) { /* already gone with its view */ }
        }
        watched = [];
    }
    function rewatch() {
        unwatch();
        const list = [];
        for (let p = slot; p; p = p.parent) {
            for (const s of [p.xChanged, p.yChanged, p.widthChanged, p.heightChanged, p.visibleChanged, p.opacityChanged]) s.connect(f.place);
            list.push(p);
        }
        watched = list;
        place();
    }
    function place() {
        if (!slot || !parent) { slotShown = false; return; }
        const p = slot.mapToItem(parent, 0, 0);
        x = p.x;
        y = p.y;
        width = slot.width;
        height = slot.height;
        let o = 1;
        for (let q = slot; q; q = q.parent) o *= q.opacity;
        opacity = o;
        slotShown = slot.visible;
    }
}
