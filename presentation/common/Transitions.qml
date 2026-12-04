import QtQuick
import Quickshell
import "transitions.mjs" as T

// The transition hooks: one presentation-level object (not a model, not a contract) that
// skins listen to, so a skin can animate a change once and then stop. shell.qml, the bars
// and the lock screen report what happened; this turns it into signals. The last events are
// kept in `log` for the dump (tests, debugging).
//   workspaceChanged(output, fromSlot, toSlot, direction): per output, when its workspace
//     contract's slot changes between two slots; direction from transitions.mjs (the
//     shortest way round `count` slots, ties clockwise).
//   compactChanged(compact)        popoverOpened(component, anchor) / popoverClosed(component)
//   lockShown()                    unlockRequested(): PAM said yes; a lock view may hold the
//                                  unlock for its transition (LockScreen, lock.transitionMaxMs)
Scope {
    id: root

    signal workspaceChanged(string output, int fromSlot, int toSlot, string direction)
    signal compactChanged(bool compact)
    signal popoverOpened(string component, var anchor)
    signal popoverClosed(string component)
    signal lockShown()
    signal unlockRequested()

    // config appearance.motion ("full" | "reduced" | "none"): what a skin animating a hook
    // should do (reduced: no movement, at most a fade; none: change at once). Set by shell.qml.
    property string motion: "full"

    property var log: []
    property var lastSlot: ({})

    function note(ev) {
        log = log.concat([Object.assign({ t: Date.now() }, ev)]).slice(-32);
    }

    // A workspace contract's slot on `output` (null when unmapped). The first report of an
    // output only records it; an unmapped slot is remembered as null, so 1 → unmapped → 2
    // fires nothing (there is no slot to come from).
    function workspace(output, slot, count) {
        const from = output in lastSlot ? lastSlot[output] : undefined;
        const m = Object.assign({}, lastSlot);
        m[output] = slot;
        lastSlot = m;
        if (from === undefined || from === null || slot === null || from === slot) return;
        const d = T.direction(from, slot, count);
        note({ ev: "workspaceChanged", output, from, to: slot, direction: d.direction, steps: d.steps });
        workspaceChanged(output, from, slot, d.direction);
    }
    function compact(on) { note({ ev: "compactChanged", compact: on }); compactChanged(on); }
    function popoverOpen(name, anchor) { note({ ev: "popoverOpened", component: name, anchor }); popoverOpened(name, anchor); }
    function popoverClose(name) { note({ ev: "popoverClosed", component: name }); popoverClosed(name); }
    function lockUp() { note({ ev: "lockShown" }); lockShown(); }
    function unlockAsked() { note({ ev: "unlockRequested" }); unlockRequested(); }
}
