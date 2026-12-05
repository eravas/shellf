pragma Singleton

import QtQuick
import Quickshell

// brut's tokens for every view, with the active scheme resolved (Stage 10e). Filled by the
// skin's data object (Brut.qml) from skins/brut/tokens.json; nothing here holds a value of
// its own. Views read `Tokens.t.color.plate`, `Tokens.t.space.row.height` …, and use pick()
// for a size that differs by bar width. `ok` is false until a usable file has been read.
Singleton {
    property var owner: null          // the active Brut.qml instance owning this singleton
    property var t: null              // tokens.mjs resolve(): { scheme, color, type, radius, … }
    property string display: ""       // the display family as the font loader registered it
    property string dir: ""           // skins/brut/ as a URL, for patterns
    readonly property bool ok: t !== null

    function pick(v, compact) { return v !== null && typeof v === "object" ? (compact ? v.compact : v.expanded) : v; }
    // A pattern tile for the active scheme (scripts/gen-patterns.mjs).
    function pattern(name) { return t ? `${dir}patterns/${t.scheme}/${name}.png` : ""; }
    // Log a note once per run (a malformed glyph, …), however many views hit it.
    property var said: []
    function once(msg) {
        if (said.includes(msg)) return;
        said = said.concat([msg]);
        console.warn(`shellf skin brut: ${msg}`);
    }
    function family(role) { return t ? (role === "display" && display !== "" ? display : t.type.family[role]) : ""; }
}
