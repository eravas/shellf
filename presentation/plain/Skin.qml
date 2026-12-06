import QtQuick
import Quickshell
import Quickshell.Io
import "skin.mjs" as S

// The plain skin's data: tokens for `scheme` (skins/plain/tokens-<scheme>.json) and the
// icon rules (skins/plain/icons.json). Read synchronously at start (blockLoading), so a bar
// never draws unstyled, and watched, so saving a token file restyles the running shell.
// A scheme without a token file falls back to dark, with `error` set. If even that, or the
// rules, can't be read or lack a token the QML uses, `ok` is false and the bar shows the
// debug presentation instead (debug stays the fallback).
Scope {
    id: root
    required property string scheme

    readonly property string dir: decodeURIComponent(Qt.resolvedUrl("../../skins/plain/").toString().replace(/^file:\/\//, ""))
    property var tokens: null
    property var icons: ({})
    property string error: ""
    property bool loadedOnce: false
    readonly property bool ok: tokens !== null && error.indexOf("unusable") < 0
    // For the bar host (Bar.qml): its ground colour and how items are spaced along it.
    readonly property var bar: tokens ? ({ color: tokens.colors.bar, padding: tokens.spacing.barPadding, gap: tokens.spacing.itemGap }) : null

    // text() reads synchronously (blockLoading); a missing file gives "", which fails to parse.
    function parse(view) {
        try {
            return JSON.parse(view.text());
        } catch (e) {
            return null;
        }
    }
    function update() {
        const wanted = parse(schemeFile);
        const t = wanted ?? parse(darkFile);
        const i = parse(iconFile);
        const problems = t ? S.checkTokens(t) : ["no readable token file"];
        if (!i) problems.push("icons.json unreadable");
        if (problems.length > 0) {
            tokens = null;
            error = `plain skin unusable: ${problems.slice(0, 3).join("; ")}`;
        } else {
            tokens = t;
            icons = i;
            error = wanted ? "" : `no tokens for scheme "${scheme}"; using dark`;
        }
        // A scheme plain has no file for isn't a fault (plain has only dark; the default
        // scheme is brut's light, Stage 10e): information. An unusable skin is a warning.
        if (error && !tokens) console.warn(`shellf skin: ${error}`);
        else if (error) console.info(`shellf skin: plain: ${error}`);
    }

    FileView {
        id: schemeFile
        path: `${root.dir}tokens-${root.scheme}.json`
        blockLoading: true
        watchChanges: true
        printErrors: false
        onFileChanged: reload()
        onLoaded: if (root.loadedOnce) root.update()
        onLoadFailed: if (root.loadedOnce) root.update()
    }
    FileView {
        id: darkFile
        path: `${root.dir}tokens-dark.json`
        blockLoading: true
        watchChanges: true
        printErrors: false
        onFileChanged: reload()
        onLoaded: if (root.loadedOnce) root.update()
    }
    FileView {
        id: iconFile
        path: `${root.dir}icons.json`
        blockLoading: true
        watchChanges: true
        onFileChanged: reload()
        onLoaded: if (root.loadedOnce) root.update()
        onLoadFailed: if (root.loadedOnce) root.update()
    }
    Component.onCompleted: { loadedOnce = true; update(); }
}
