import QtQuick

// Coalesces level writes (Stage 10c): a slider drag sends many targets; at most one write is
// in flight, and while it is, only the newest target waits. When the write finishes, that
// newest one (if any) is written next; older ones are dropped. Nothing queues unboundedly.
//   writer(target, done): starts one write; calls done() when it has finished (ok or not).
//   settled(): no write in flight and none waiting (re-read the level now).
QtObject {
    id: root
    property var writer: null
    property var pending: null       // the newest target waiting, or null
    property bool running: false
    property int writes: 0           // writes started (for the dump and tests)
    signal settled()

    function submit(target) {
        if (running) { pending = target; return; }
        start(target);
    }
    function start(target) {
        running = true;
        writes++;
        writer(target, finish);
    }
    function finish() {
        if (pending !== null) {
            const t = pending;
            pending = null;
            start(t);
            return;
        }
        running = false;
        settled();
    }
}
