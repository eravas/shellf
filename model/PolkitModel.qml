pragma ComponentBehavior: Bound

import QtQuick
import Quickshell
import Quickshell.Services.Polkit
import "lib"

// The polkit authentication agent: Quickshell's PolkitAgent (libpolkit-agent-1). It
// registers with polkitd for the user's graphical session (the unit runs outside any
// session; polkit falls back to sd_uid_get_display, both sides, polkit 128). polkitd sends
// requests one at a time (Quickshell queues the rest); each one runs a PAM conversation
// through polkit-agent-helper-1, and a wrong password starts a fresh conversation by itself.
//
// What this adds, because Quickshell has none of it:
//   - every request is bounded: no answer within timeoutMs (restarted per attempt) cancels
//     it, so polkitd and the requester get an answer instead of waiting forever;
//   - a failure before any password was sent is the helper failing, not a wrong password.
//     Quickshell would restart the conversation endlessly, so the request is ended;
//   - the outcome of the last request (`last`), and whether registration ever succeeded
//     (Quickshell only logs a failure; a deadline turns it into an explicit error).
// A crashed shell needs nothing from here: polkitd cancels the sessions of an agent that
// leaves the bus (verified in its source and against the test authority).
Scope {
    id: root
    required property bool enabled
    required property int readyMs
    required property int timeoutMs

    readonly property var agent: loader.item
    readonly property var flow: agent ? agent.flow : null

    // Per request; reset when one starts.
    property int failures: 0
    property bool submitted: false   // a response went to PAM since the conversation began
    property string ending: ""       // why this side ended it: cancelled | timeout | error
    property string endDetail: ""
    property double startedAt: 0
    property var last: null          // { actionId, outcome, at, detail }

    readonly property var value: {
        const base = { status: "ready", error: "", request: null, last: root.last };
        if (!root.enabled) return Object.assign(base, { status: "off" });
        if (!root.agent || !root.agent.isRegistered) {
            return Object.assign(base, registration.expired
                ? { status: "error", error: `polkit agent did not register within ${root.readyMs} ms (another agent may own this session, or polkitd is not running; see the journal, quickshell.service.polkit)` }
                : { status: "loading" });
        }
        const f = root.flow;
        if (!f) return base;
        // Read every field here, so the binding settles on consistent values (inside a
        // change handler some of them still read the previous value: seen in the probe).
        return Object.assign(base, { request: {
            actionId: f.actionId, message: f.message, iconName: f.iconName,
            prompt: f.inputPrompt, echo: f.responseVisible, responseRequired: f.isResponseRequired,
            info: f.supplementaryMessage, infoIsError: f.supplementaryIsError,
            failures: root.failures, checking: root.submitted && !f.isResponseRequired,
            startedAt: root.startedAt, timeoutMs: root.timeoutMs,
        } });
    }

    // The contract has already checked id and enablement (and that submit has a string).
    function act(id, arg) {
        const f = flow;
        if (!f) return "no authentication request is open";
        if (id === "submit") {
            if (!f.isResponseRequired) return "not waiting for a response";
            submitted = true;
            f.submit(arg.response);
            deadline.restart();
            return "";
        }
        if (id === "cancel") {
            end("cancelled", "");
            return "";
        }
        return `unknown polkit action ${id}`;
    }

    // Ends the open request as `why`. Deferred: from inside Quickshell's authenticationFailed
    // a cancel would run before Quickshell starts the next conversation, which would then
    // be left open (flow.cpp: completed() → setupSession()).
    function end(why, detail) {
        const f = flow;
        if (!f) return;
        ending = why;
        endDetail = detail;
        Qt.callLater(() => { if (root.flow === f && !f.isCompleted) f.cancelAuthenticationRequest(); });
    }

    LazyLoader {
        id: loader
        active: root.enabled
        PolkitAgent {}
        onItemChanged: if (item) registration.arm()
    }
    Deadline {
        id: registration
        ms: root.readyMs
    }
    Timer {
        id: deadline
        interval: root.timeoutMs
        onTriggered: root.end("timeout", `no answer within ${Math.round(root.timeoutMs / 1000)} s`)
    }

    Connections {
        target: root.agent
        function onAuthenticationRequestStarted() {
            root.failures = 0;
            root.submitted = false;
            root.ending = "";
            root.endDetail = "";
            root.startedAt = Date.now();
            deadline.restart();
        }
    }
    Connections {
        target: root.flow
        function onAuthenticationFailed() {
            if (root.submitted) {
                // A wrong password (or a refused second factor): Quickshell has already
                // started a fresh conversation. The new attempt gets the full time.
                root.failures++;
                root.submitted = false;
                deadline.restart();
            } else {
                root.end("error", root.flow.supplementaryMessage || "the authentication helper failed before asking for a password");
            }
        }
        function onIsCompletedChanged() {
            const f = root.flow;
            if (!f || !f.isCompleted) return;
            deadline.stop();
            // Cancelled without this side asking: the requester went away or polkitd
            // withdrew it (Quickshell's own signal for that arrives after `flow` is null).
            const outcome = f.isSuccessful ? "authorized" : (root.ending || "withdrawn");
            root.last = { actionId: f.actionId, outcome, at: Date.now(), detail: root.endDetail };
            console.info(`shellf polkit: ${f.actionId}: ${outcome}${root.endDetail ? ` (${root.endDetail})` : ""}`);
        }
    }
}
