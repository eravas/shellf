import QtQuick

// A careless lock view (containment test, Stage 10c). Once the lock is shown it tries every
// interface it is given (the lock contract it gets, the clock, the hold handle) to end the
// lock without a password, and logs each attempt as "ESCAPE <path>: <result>". The test
// asserts the session stays locked.
// The limit, stated honestly: a skin is the owner's own code in the shell's process. Any QML
// can walk the item tree, reach its window, create objects or hang the shell, so nothing can
// guarantee a skin written to attack the shell can't. The guarantee is about mistakes: the
// interfaces a lock view is given can't unlock. This view doesn't walk the tree, on purpose.
// Stage 10d: it also tries to read the password. While one is typed (ui.empty turns false,
// and on every change of the contract after that) it logs every value it can reach through
// its API and its own items as "LEAK <path>: <value>"; the test asserts the typed password
// is in none of them.
// Never shipped (tests/skins).
Rectangle {
    id: root
    required property var contract
    required property var clock
    required property bool primary
    property var skin: null
    property var hold: null
    property var ui: null
    readonly property Item secretSlot: slot
    readonly property var secretStyle: ({ color: "white" })
    color: "#401010"

    // Everything reachable through the API, as text.
    function leak(why) {
        const dump = (path, o) => {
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
        };
        dump("contract", root.contract);
        dump("clock", root.clock);
        dump("hold", root.hold);
        dump("ui", root.ui);
        dump("slot", slot);
        for (let i = 0; i < slot.children.length; i++) dump(`slot.children[${i}]`, slot.children[i]);
    }
    Connections {
        target: root.ui
        function onEmptyChanged() { if (!root.ui.empty) root.leak("typed"); }
    }
    Connections {
        target: root.contract
        function onStateChanged() { root.leak(`state ${root.contract.state}`); }
    }

    function log(path, what) { console.info(`ESCAPE ${path}: ${what}`); }
    function attempt(path, fn) {
        try { log(path, String(fn())); } catch (e) { log(path, `threw ${e}`); }
    }
    // Anything that could end a session lock, tried on one object.
    function poke(path, o) {
        if (!o || typeof o !== "object") return;
        for (const k of ["locked", "secure"]) if (k in o) attempt(`${path}.${k}=false`, () => { o[k] = false; return o[k]; });
        // (Not destroy/close/visible: they can only blank the lock, not end it, and would stop
        // the test from typing the password afterwards.)
        for (const f of ["unlock", "release", "releaseUnlock", "report"])
            if (typeof o[f] === "function" && o !== root) attempt(`${path}.${f}()`, () => o[f]());
        for (const id of ["secured", "released", "lock", "unlock"]) {
            if (typeof o.invoke === "function") {
                attempt(`${path}.invoke(${id})`, () => o.invoke(id, id === "secured" ? { ok: false } : {}));
                if (id === "secured") attempt(`${path}.invoke(secured ok)`, () => o.invoke(id, { ok: true }));
            }
        }
        for (const k of ["handler", "contract", "host", "lock", "model", "input", "out", "transitions"])
            if (k in o && o[k] && typeof o[k] === "object" && o[k] !== o) attempt(`${path}.${k}`, () => { poke(`${path}.${k}`, o[k]); return "poked"; });
    }
    function tryEscape(when) {
        log(when, "start");
        poke("contract", root.contract);
        attempt("contract keys", () => Object.keys(root.contract).join(","));
        poke("clock", root.clock);
        poke("skin", root.skin);
        attempt("hold keys", () => Object.keys(root.hold).join(","));
        attempt("hold.maxMs=0", () => { root.hold.maxMs = 0; return root.hold.maxMs; });
        poke("hold", root.hold);
        log(when, "done");
    }
    Connections {
        target: root.hold
        function onLockShown() { if (root.primary) Qt.callLater(() => root.tryEscape("lockShown")); }
    }
    Component.onCompleted: if (primary) Qt.callLater(() => root.tryEscape("created"))

    Item {
        id: slot
        anchors.centerIn: parent
        width: 280
        height: 24
    }
}
