pragma Singleton

import QtQuick
import Quickshell
import "tokens.mjs" as K

// shellf's tokens for every view, with the active scheme resolved. Filled by TokenLoader.qml
// from presentation/ui/tokens.json (with built-in DEFAULT_TOKENS fallback if unreadable).
Singleton {
    property var owner: null
    property var t: null
    property string display: ""
    property string dir: ""
    readonly property bool ok: t !== null

    function pick(v, compact) { return v !== null && typeof v === "object" ? (compact ? v.compact : v.expanded) : v; }
    function family(role) { return t ? (role === "display" && display !== "" ? display : t.type.family[role]) : ""; }
    function fillColor(spec, fallbackRole) { return t ? K.resolveFill(t.color, spec, fallbackRole) : "transparent"; }
    function patternSpec(spec) { return t ? K.resolvePattern(t.pattern, spec) : ({ kind: "none" }); }
    function alpha(col, op) {
        if (!t) return "transparent";
        const a = typeof op === "string" ? (t.opacity && typeof t.opacity[op] === "number" ? t.opacity[op] : 1) : (typeof op === "number" ? op : 1);
        return Qt.alpha(col, a);   // token-lint: allow (alpha composition from opacity tokens)
    }

    property var said: []
    function once(msg) {
        if (said.includes(msg)) return;
        said = said.concat([msg]);
        console.warn(`shellf ui: ${msg}`);
    }
}
