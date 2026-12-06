import QtQuick
import Quickshell
import Quickshell.Io
import "tokens.mjs" as K

// brut's data object (files.data; Stage 10e): reads skins/brut/tokens.json synchronously at
// start (a bar never draws unstyled), checks it (tokens.mjs), resolves `scheme` and fills the
// Tokens singleton every view reads. Watched: saving tokens.json restyles the running shell;
// switching appearance.scheme is instant (SkinHost sets `scheme`).
// ok false (unreadable or unusable file) makes the skin unusable: SkinHost falls back to
// plain. Notes that don't stop it (an unknown scheme, a Plex family not installed, the
// display font not loading) are in `error` and logged once each.
Scope {
    id: root
    required property string scheme

    readonly property string dir: Qt.resolvedUrl(".").toString()
    property bool ok: false
    property string error: ""
    // For the bar host (Bar.qml) and skinned overlays: ground, spacing, and resolved tokens.
    readonly property var bar: Tokens.ok ? ({ color: Tokens.t.color.barGround, padding: Tokens.t.space.barPad.expanded, gap: Tokens.t.space.barPad.expanded }) : null
    readonly property var tokens: Tokens.t
    property var said: []
    property string displayFile: ""
    property bool loadedOnce: false
    property var fontFamiliesCache: null

    function note(msg) {
        if (said.includes(msg)) return;
        said = said.concat([msg]);
        console.warn(`shellf skin brut: ${msg}`);
    }
    function update() {
        let raw = null;
        try { raw = JSON.parse(file.text()); } catch (e) { raw = null; }
        const problems = raw ? K.check(raw) : ["tokens.json unreadable"];
        if (problems.length > 0) {
            ok = false;
            error = `brut unusable: ${problems.slice(0, 3).join("; ")}`;   // token-lint: allow (how many problems a message lists)
            note(error);
            return;
        }
        displayFile = raw.type.displayFile;
        const s = K.schemeFor(raw, scheme);
        const notes = s.note ? [s.note] : [];
        const fams = fontFamiliesCache ?? (fontFamiliesCache = Qt.fontFamilies());
        for (const role of ["ui", "mono"]) {
            const f = raw.type.family[role];
            if (!fams.includes(f)) notes.push(`font "${f}" is not installed (ttf-ibm-plex); text falls back`);   // token-lint: allow (a package name in a log line)
        }
        if (display.status === FontLoader.Error) notes.push(`the display font (${raw.type.displayFile}) did not load; titles fall back`);
        for (const n of notes) note(n);
        Tokens.owner = root;
        Tokens.dir = dir;
        Tokens.t = K.resolve(raw, s.scheme);
        error = notes.join("; ");
        ok = true;
    }
    onSchemeChanged: update()

    FontLoader {
        id: display
        source: root.displayFile !== "" ? root.dir + root.displayFile : ""   // type.displayFile
        onStatusChanged: {
            if (status === FontLoader.Ready && (Tokens.owner === null || Tokens.owner === root)) Tokens.display = name;
            if (status === FontLoader.Error) root.update();
        }
    }
    FileView {
        id: file
        path: `${root.dir.replace(/^file:\/\//, "")}tokens.json`
        blockLoading: true
        watchChanges: true
        printErrors: false
        onFileChanged: reload()
        onLoaded: if (root.loadedOnce) root.update()
        onLoadFailed: if (root.loadedOnce) root.update()
    }
    Component.onCompleted: { loadedOnce = true; update(); }
    Component.onDestruction: if (Tokens.owner === root) Tokens.owner = null
}
