# Polkit agent: crash (unbounded recursion) when the session can't start: unknown uid or group identity

**Status:** reproduced (Quickshell 0.3.2, Arch package; polkit 128; Qt 6.12.1). Before the
probe this was an inference from the source; the probe below turned it into a crash.
Draft for upstream (quickshell-mirror/quickshell issues). Not filed yet.

## Summary
If `polkit_agent_session_initiate()` fails synchronously, Quickshell restarts the session
from inside the failure callback, which fails synchronously again, and so on until the stack
overflows. `qs` crashes (here after about 9,100 nested attempts, each logging the same GLib
warning). Two ways the session fails synchronously (polkitagentsession.c, polkit 128):
- the selected identity is not a `unix-user` → `g_warning ("Unsupported identity type")`;
- the uid has no passwd entry → `g_warning ("No user with uid %d", uid)`.

Both end in `complete_session (session, FALSE)` before `initiate()` returns.

How likely in practice: polkitd expands `unix-group` identities into users before calling
an agent, so the group case needs a non-polkitd caller. A `unix-user` identity from a polkit
rule is passed through unchecked, though, so an admin rule naming a deleted user, or a uid
NSS can't resolve in the agent's process (e.g. a userdb-only account), triggers the crash
from a real polkitd. `AuthFlow` also selects the first identity by default, so one bad entry
first in the list is enough.

## Cause (src/services/polkit/flow.cpp, v0.3.2)
```cpp
void AuthFlow::setupSession() {
	delete this->currentSession;
	this->currentSession = new Session(..., this);
	QObject::connect(this->currentSession, &Session::completed, this, &AuthFlow::completed);
	...
	this->currentSession->initiate();          // may emit completed(false) synchronously
}

void AuthFlow::completed(bool gainedAuthorization) {
	if (gainedAuthorization) { ... }
	else if (this->bIsCancelled.value()) { ... }
	else {
		this->bFailed = true;
		emit this->authenticationFailed();
		this->setupSession();                  // recursion; also deletes the emitting session
	}
}
```
`setupSession()` is also called from the `AuthFlow` constructor, so the recursion starts
inside `PolkitAgentImpl::activateAuthenticationRequest()`. Besides the recursion,
`setupSession()` deletes `currentSession` while that session is still emitting `completed`.

Suggested fix: retry only after a failure that followed a response (a wrong password), or
defer the restart (`QMetaObject::invokeMethod(..., Qt::QueuedConnection)`) and cap
consecutive failures without user input; on a session that fails before any prompt, cancel
the request (`mRequest->cancel(...)`) and complete the flow.

## Minimal reproduction (no real account, no PAM involved)
The failure happens in the agent process before any helper or PAM runs.
1. The same agent config as in the other report (a bare `PolkitAgent`).
2. Run `qs` with `DBUS_SYSTEM_BUS_ADDRESS` pointing at a private `dbus-daemon`, and on that
   bus a stand-in `org.freedesktop.PolicyKit1` that accepts `RegisterAuthenticationAgent` and
   then calls the agent:
   `BeginAuthentication("org.test.crash", "Repro", "dialog-password", {}, "c1",
   [("unix-user", {"uid": <uint32 4000000>})])` (any uid without a passwd entry), or with
   `[("unix-group", {"gid": <uint32 10>})]`.
   (Stand-in used here: shellf's `tests/headless/polkit-authority.py`, command
   `begin c1 4000000 org.test.crash Repro` or `begin c1 g:10 org.test.crash Repro`.)
3. Result, both variants: the log fills with `No user with uid 4000000` (or `Unsupported
   identity type`), ~9,100 times, then "Quickshell has crashed"; exit status 255. The
   stand-in sees the agent vanish and its call fails with `NoReply`.

Crash report stack (repeating part, Quickshell 0.3.2 RelWithDebInfo; the quickshell and Qt
frames are unsymbolized addresses in the report, the names in brackets are read from the
source, not from the trace):
```
#15 g_signal_emit_by_name                 libgobject-2.0.so.0
#16 polkit_agent_session_initiate         libpolkit-agent-1.so.0
#17 [Qt signal dispatch]                  libQt6Core.so.6
#18 [Session::completed → AuthFlow::completed → setupSession]  quickshell
#19 g_closure_invoke                      libgobject-2.0.so.0
...  repeats until the stack is exhausted
```
