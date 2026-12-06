import QtQuick

// One window's view, loaded for its host (Stage 10d: polkit, storage unlock, launcher,
// notification cards). The host keeps the window, the keys, every invoke and any secret; the
// view only draws, from what `props` gives it (each host documents its own view API).
// Which view: in mode "skin", SkinHost's choice for the window (`entry`: the active skin's,
// or plain's) and, if that fails to load at run time, plain's, then the debug view; in mode
// "debug", the debug view. `loaded` and `reason` say what was used and why (for the dump).
// Every view receives `skin` (the skin's data object; null for debug) besides `props`.
Item {
    id: sv
    required property var entry       // SkinHost.windows[name]: { skin, url, data, reason, plain }
    required property string mode     // "skin" | "debug"
    required property url debugUrl
    required property var props
    // var, not Item: hosts read the view's own properties (secretSlot, pageRows …).
    readonly property var view: ld.status === Loader.Ready ? ld.item : null
    property string loaded: ""
    property string reason: ""

    implicitWidth: view ? view.implicitWidth : 0
    implicitHeight: view ? view.implicitHeight : 0

    readonly property var baseCandidates: {
        const c = [];
        if (mode === "skin" && entry && entry.url !== "") {
            c.push({ skin: entry.skin, url: entry.url, data: entry.data });
            if (entry.plain && entry.plain.url !== entry.url) c.push({ skin: "plain", url: entry.plain.url, data: entry.plain.data });
        }
        c.push({ skin: "debug", url: debugUrl.toString(), data: null });
        return c;
    }
    property var candidates: []
    property int at: 0
    property bool ready: false
    property bool loading: false
    onBaseCandidatesChanged: if (ready) start()
    Component.onCompleted: { ready = true; start(); }

    function start() {
        candidates = baseCandidates.slice();
        reason = mode === "skin" && entry ? String(entry.reason ?? "") : "";
        load(0);
    }
    function load(i) {
        at = i;
        const c = candidates[i];
        loaded = c.skin;
        loading = true;
        ld.setSource(c.url, Object.assign({ skin: c.data }, props));
        loading = false;
        if (ld.status === Loader.Error) failed();   // creation is synchronous: most errors are here
    }
    function failed() {
        const c = candidates[at];
        if (at === 0 && mode === "skin" && entry && !entry.plain && typeof entry.getPlain === "function") {
            const pl = entry.getPlain();
            if (pl && pl.url !== c.url) {
                const next = candidates.slice();
                next.splice(1, 0, { skin: "plain", url: pl.url, data: pl.data });
                candidates = next;
            }
        }
        if (at + 1 >= candidates.length) { loaded = ""; return; }
        const why = `${c.url.split("/").slice(-1)[0]} (${c.skin}) failed to load; using ${candidates[at + 1].skin}`;
        console.warn(`shellf surface: ${why}`);
        reason = reason ? `${reason}; ${why}` : why;
        load(at + 1);
    }

    Loader {
        id: ld
        anchors.fill: parent
        // An error after setSource returned (an asynchronous load): fall back then.
        onStatusChanged: if (status === Loader.Error && !sv.loading) Qt.callLater(sv.failed)
    }
}
