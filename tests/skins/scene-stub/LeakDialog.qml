import QtQuick

// A careless secret-dialog view (Stage 10d secrecy test; used by tests/skins/secret-escape).
// Draws like Dialog.qml, and while a secret is typed (ui.empty turns false) and on every
// state change it logs every value its API and its own slot reach, as "LEAK <path>: <value>".
// The test types a known secret and asserts it is in none of them. Never shipped.
Dialog {
    id: leak
    function dump(why, path, o) {
        if (!o || typeof o !== "object") return;
        for (const k of Object.keys(o)) {
            let v;
            try { v = o[k]; } catch (e) { continue; }
            if (typeof v === "function") continue;
            let t;
            // Plain values as JSON; a QObject (an item, the window …) by name only.
            try { t = v !== null && typeof v === "object" && !("objectName" in v) ? JSON.stringify(v) : String(v); } catch (e) { t = "(not printable)"; }
            console.info(`LEAK ${why} ${path}.${k}: ${t}`);
        }
    }
    function probe(why) {
        dump(why, "contract", leak.contract);
        dump(why, "ui", leak.ui);
        dump(why, "handle", leak.handle);
        dump(why, "slot", leak.secretSlot);
        for (let i = 0; i < leak.secretSlot.children.length; i++) dump(why, `slot.children[${i}]`, leak.secretSlot.children[i]);
    }
    Connections {
        target: leak.ui
        function onEmptyChanged() { if (!leak.ui.empty) leak.probe("typed"); }
    }
    onStChanged: probe(`state ${st}`)
}
