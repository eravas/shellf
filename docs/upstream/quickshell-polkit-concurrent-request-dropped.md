# Polkit agent: a second request while one is open replaces it; the first is never answered

**Status:** reproduced (Quickshell 0.3.2, Arch package; polkit 128; Qt 6.12.1).
Draft for upstream (quickshell-mirror/quickshell issues). Not filed yet.

## Summary
`PolkitAgent` documents a queue: "Incoming authentication requests are queued in the order
that they arrive. If none is queued, a request starts processing right away. Otherwise, it
will wait until prior requests are done." In practice a request that arrives while another
is open replaces `PolkitAgent.flow`. The earlier request's `BeginAuthentication` call is
never answered: the requester (pkexec, a D-Bus service) waits until the agent unregisters or
exits. polkitd itself calls the agent with no timeout (`G_MAXINT`).

## Cause (src/services/polkit/agentimpl.cpp, v0.3.2)
```cpp
void PolkitAgentImpl::initiateAuthentication(AuthRequest* request) {
	this->queuedRequests.emplace_back(request);
	if (this->queuedRequests.size() == 1) {
		this->activateAuthenticationRequest();
	}
}
```
`activateAuthenticationRequest()` pops the request off `queuedRequests`, so while a flow is
open the queue is empty. A second request therefore makes the size 1 again and is activated
at once: `bActiveFlow` is overwritten with the new `AuthFlow`. The old flow is neither
completed nor deleted, and its `AuthRequest` (with the `GTask` that answers polkitd) is never
returned. The check should be "no active flow and this is the only queued request", e.g.
`if (this->bActiveFlow.value() == nullptr && this->queuedRequests.size() == 1)`.

A second effect: `finishAuthenticationRequest()` acts on whatever flow is active, not on the
sender. If the orphaned flow is later cancelled through a stale reference while another flow
is open, `isCompletedChanged` of the orphan finishes (and deletes) the *current* flow, whose
request is then never answered either.

## Minimal reproduction
Any agent config, for example:
```qml
import Quickshell
import Quickshell.Services.Polkit
ShellRoot {
    PolkitAgent {
        id: agent
        onAuthenticationRequestStarted: console.log("started", agent.flow.actionId, agent.flow.message)
    }
}
```
1. Run it in a graphical session with no other polkit agent registered.
2. In terminal A: `pkexec true`. The request starts (log line).
3. In terminal B, while A is still waiting: `pkexec echo second`. A second "started" line
   appears and `agent.flow` now belongs to B.
4. Cancel B (`agent.flow.cancelAuthenticationRequest()`) or let it succeed.
5. Terminal A never returns. Expected: A's request is shown after B ends (or is answered).
   It returns only when the agent exits (polkitd then cancels the vanished agent's sessions).

Reproduced here without a live polkitd: a stand-in `org.freedesktop.PolicyKit1` on a private
system bus sent `BeginAuthentication` twice; the first call got no reply until the agent
process was killed (then `org.freedesktop.DBus.Error.NoReply`).

## Workaround used downstream
Remember the flow that was open when `authenticationRequestStarted` fires again. Once
`PolkitAgent.flow` is null (nothing open), call `cancelAuthenticationRequest()` on the
remembered flow, so its requester gets "not authorized" instead of hanging. (Doing it while
another flow is open finishes the wrong flow, see above.)
