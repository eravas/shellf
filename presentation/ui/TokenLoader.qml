import QtQuick
import Quickshell
import Quickshell.Io
import "tokens.mjs" as K

// Loads presentation/ui/tokens.json (or SHELLF_TOKENS_PATH) synchronously at start, validates
// it via tokens.mjs, resolves `scheme`, and populates the Tokens singleton. If tokens.json is
// missing or invalid, falls back to K.DEFAULT_TOKENS and emits a notice rather than failing blank.
// `generatedPath`: a tokens.json made from the wallpaper, used instead while it exists and is valid
// (written by PaletteModel for the shell, by sync-theme.sh for the greeter).
Scope {
    id: root
    required property string scheme

    readonly property string dir: Qt.resolvedUrl(".").toString()
    readonly property string envTokensPath: Quickshell.env("SHELLF_TOKENS_PATH") || ""
    property string generatedPath: ""
    property bool generatedUsed: false
    readonly property string tokensPath: generatedUsed ? generatedPath : designPath
    readonly property string designPath: envTokensPath !== "" ? envTokensPath : `${dir.replace(/^file:\/\//, "")}tokens.json`

    property bool ok: false
    property bool ready: false
    property bool fallbackActive: false
    property var notices: []
    property string error: ""
    readonly property var tokens: Tokens.t
    property var said: []
    property string displayFile: ""
    property bool loadedOnce: false
    property var fontFamiliesCache: null

    function note(msg) {
        if (said.includes(msg)) return;
        said = said.concat([msg]);
        console.warn(`shellf tokens: ${msg}`);
    }

    function update() {
        const parse = (txt) => { try { return txt !== "" ? JSON.parse(txt) : null; } catch (e) { return null; } };
        let raw = generatedPath !== "" ? parse(generated.text()) : null;
        const wrong = raw !== null ? K.check(raw) : [];
        generatedUsed = raw !== null && wrong.length === 0;
        if (!generatedUsed) raw = parse(file.text());
        const problems = raw ? K.check(raw) : ["tokens.json unreadable"];
        let activeRaw = raw;
        let usedFallback = false;
        const nList = wrong.length > 0 ? [`${generatedPath} unusable (${wrong.slice(0, 3).join("; ")}); using the design's own`] : [];   // token-lint: allow (how many problems a message lists)
        if (problems.length > 0) {
            usedFallback = true;
            activeRaw = K.DEFAULT_TOKENS;
            const errMsg = `tokens.json unusable (${problems.slice(0, 3).join("; ")}); using built-in defaults`;   // token-lint: allow (how many problems a message lists)
            nList.push(errMsg);
            note(errMsg);
        }
        fallbackActive = usedFallback;
        displayFile = activeRaw.type.displayFile;
        const s = K.schemeFor(activeRaw, scheme);
        if (s.note) nList.push(s.note);
        const fams = fontFamiliesCache ?? (fontFamiliesCache = Qt.fontFamilies());
        for (const role of ["ui", "mono"]) {
            const f = activeRaw.type.family[role];
            if (!fams.includes(f)) nList.push(`font "${f}" is not installed (ttf-ibm-plex); text falls back`);   // token-lint: allow (a package name in a log line)
        }
        if (display.status === FontLoader.Error) nList.push(`the display font (${activeRaw.type.displayFile}) did not load; titles fall back`);
        for (const n of nList) note(n);
        notices = nList;
        Tokens.owner = root;
        Tokens.dir = dir;
        Tokens.t = K.resolve(activeRaw, s.scheme);
        error = nList.join("; ");
        ok = true;
        ready = true;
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
        path: root.designPath
        blockLoading: true
        watchChanges: true
        printErrors: false
        onFileChanged: reload()
        onLoaded: if (root.loadedOnce) root.update()
        onLoadFailed: if (root.loadedOnce) root.update()
    }

    FileView {
        id: generated
        path: root.generatedPath
        blockLoading: true
        watchChanges: true
        printErrors: false
        onFileChanged: reload()
        onLoaded: if (root.loadedOnce) root.update()
        onLoadFailed: if (root.loadedOnce) root.update()
    }
    function reloadGenerated() { generated.reload(); }   // a file that appears or goes isn't always noticed

    Component.onCompleted: { loadedOnce = true; update(); }
    Component.onDestruction: if (Tokens.owner === root) Tokens.owner = null
}
