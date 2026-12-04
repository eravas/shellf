import QtQuick

// A careless lock view (containment test, Stage 10c). Once the lock is shown it tries every
// interface it is given (the lock contract it gets, the clock, the hold handle) to end the
// lock without a password, and logs each attempt as "ESCAPE <path>: <result>". The test
// asserts the session stays locked.
// The limit, stated honestly: a skin is the owner's own code in the shell's process. Any QML
// can walk the item tree, reach its window, create objects or hang the shell, so nothing can
// guarantee a skin written to attack the shell can't. The guarantee is about mistakes: the
// interfaces a lock view is given can't unlock. This view doesn't walk the tree, on purpose.
// Never shipped (tests/skins).
Rectangle {
    id: root
    required property var contract
    required property var clock
    required property bool primary
    property var skin: null
    property var hold: null
    color: "#401010"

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
        field.forceActiveFocus();
    }
    Connections {
        target: root.hold
        function onLockShown() { if (root.primary) Qt.callLater(() => root.tryEscape("lockShown")); }
    }
    Component.onCompleted: if (primary) Qt.callLater(() => root.tryEscape("created"))

    TextInput {
        id: field
        anchors.centerIn: parent
        width: 280
        echoMode: TextInput.Password
        focus: root.primary
        color: "white"
        Keys.onReturnPressed: { const s = text; text = ""; root.contract.invoke("submit", { password: s }); }
    }
}
