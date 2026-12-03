#!/usr/bin/env python3
"""A stand-in polkit authority for the headless harness. It runs on a *private* bus that
the test instance uses as its system bus (DBUS_SYSTEM_BUS_ADDRESS), so the shell's real
polkit agent (Quickshell's PolkitAgent) registers here and never with the host's polkitd.

  polkit-authority.py <events-log>

Owns org.freedesktop.PolicyKit1 and exports the Authority calls an agent makes
(RegisterAuthenticationAgent[WithOptions], UnregisterAuthenticationAgent, the two
AuthenticationAgentResponse calls) plus its properties. Every event is appended to
<events-log> as one JSON line. Reads commands from stdin, one per line:
  begin <cookie> <uid|g:gid> <action-id> <message...>   BeginAuthentication on the agent (async;
                                                  its reply or error is logged as "reply")
  cancel <cookie>                                 CancelAuthentication on the agent
  quit                                            exit

What happens after BeginAuthentication is the real libpolkit-agent: it opens a session with
the host's polkit-agent-helper-1, which runs PAM for <uid>. Tests use uid 65534 (nobody),
never the owner's account: a cancelled or wrong attempt can count as a failed login.
"""
import json
import os
import sys

from gi.repository import Gio, GLib

LOG = sys.argv[1]
# Never on the host's system bus: there it would compete with polkitd for its name.
if not os.environ.get("DBUS_SYSTEM_BUS_ADDRESS", "").strip() or "system_bus_socket" in os.environ["DBUS_SYSTEM_BUS_ADDRESS"]:
    sys.exit("polkit-authority.py: DBUS_SYSTEM_BUS_ADDRESS must point at a private bus")
AGENT_IFACE = "org.freedesktop.PolicyKit1.AuthenticationAgent"
XML = """<node><interface name="org.freedesktop.PolicyKit1.Authority">
 <property name="BackendName" type="s" access="read"/>
 <property name="BackendVersion" type="s" access="read"/>
 <property name="BackendFeatures" type="u" access="read"/>
 <method name="RegisterAuthenticationAgent">
  <arg type="(sa{sv})" direction="in"/><arg type="s" direction="in"/><arg type="s" direction="in"/></method>
 <method name="RegisterAuthenticationAgentWithOptions">
  <arg type="(sa{sv})" direction="in"/><arg type="s" direction="in"/><arg type="s" direction="in"/>
  <arg type="a{sv}" direction="in"/></method>
 <method name="UnregisterAuthenticationAgent">
  <arg type="(sa{sv})" direction="in"/><arg type="s" direction="in"/></method>
 <method name="AuthenticationAgentResponse">
  <arg type="s" direction="in"/><arg type="(sa{sv})" direction="in"/></method>
 <method name="AuthenticationAgentResponse2">
  <arg type="u" direction="in"/><arg type="s" direction="in"/><arg type="(sa{sv})" direction="in"/></method>
 <signal name="Changed"/>
</interface></node>"""

bus = Gio.bus_get_sync(Gio.BusType.SYSTEM, None)
agent = {"name": None, "path": None}


def log(**ev):
    with open(LOG, "a") as f:
        f.write(json.dumps(ev) + "\n")


def on_call(conn, sender, path, iface, method, params, inv):
    p = params.unpack()
    if method in ("RegisterAuthenticationAgent", "RegisterAuthenticationAgentWithOptions"):
        subject, _locale, obj = p[0], p[1], p[2]
        agent["name"], agent["path"] = sender, obj
        log(ev="register", sender=sender, path=obj, subject=subject[0],
            session=str(subject[1].get("session-id", "")))
        # Note when the agent leaves the bus (a crash looks like this to polkitd).
        Gio.bus_watch_name_on_connection(bus, sender, Gio.BusNameWatcherFlags.NONE, None,
                                         lambda *_: log(ev="vanished", sender=sender))
    elif method == "UnregisterAuthenticationAgent":
        log(ev="unregister", sender=sender, path=p[1])
    else:
        log(ev="response", method=method)
    inv.return_value(None)


def on_get(conn, sender, path, iface, prop):
    return {"BackendName": GLib.Variant("s", "shellf-test"),
            "BackendVersion": GLib.Variant("s", "0"),
            "BackendFeatures": GLib.Variant("u", 0)}[prop]


def call_agent(method, args, cookie):
    if not agent["name"]:
        log(ev="reply", method=method, cookie=cookie, ok=False, error="no agent registered")
        return

    def done(conn, res):
        try:
            conn.call_finish(res)
            log(ev="reply", method=method, cookie=cookie, ok=True)
        except GLib.Error as e:
            log(ev="reply", method=method, cookie=cookie, ok=False,
                error=Gio.DBusError.get_remote_error(e) or e.message)

    # No timeout, as polkitd's own call (G_MAXINT): the agent alone decides when it ends.
    bus.call(agent["name"], agent["path"], AGENT_IFACE, method, args, None,
             Gio.DBusCallFlags.NONE, GLib.MAXINT, None, done)


def on_stdin(channel, cond):
    line = channel.readline()
    if not line or line.strip() == "quit":
        loop.quit()
        return False
    words = line.split(maxsplit=4)
    if words[0] == "begin" and len(words) >= 5:
        cookie, who, action = words[1], words[2], words[3]
        # "g:<gid>" sends a unix-group identity (polkitd itself expands groups to users;
        # only for the upstream repro of Quickshell's synchronous-failure recursion).
        uid = int(who[2:]) if who.startswith("g:") else int(who)
        identity = ("unix-group", {"gid": GLib.Variant("u", uid)}) if who.startswith("g:") else ("unix-user", {"uid": GLib.Variant("u", uid)})
        call_agent("BeginAuthentication",
                   GLib.Variant("(sssa{ss}sa(sa{sv}))",
                                (action, words[4].strip(), "dialog-password", {}, cookie, [identity])),
                   cookie)
        log(ev="begin", cookie=cookie, uid=uid, action=action)
    elif words[0] == "cancel" and len(words) == 2:
        call_agent("CancelAuthentication", GLib.Variant("(s)", (words[1],)), words[1])
        log(ev="cancel", cookie=words[1])
    else:
        log(ev="bad-command", line=line.strip())
    return True


bus.register_object("/org/freedesktop/PolicyKit1/Authority",
                    Gio.DBusNodeInfo.new_for_xml(XML).interfaces[0], on_call, on_get, None)
Gio.bus_own_name_on_connection(bus, "org.freedesktop.PolicyKit1", Gio.BusNameOwnerFlags.NONE,
                               lambda *_: log(ev="started"), lambda *_: log(ev="name-lost"))
loop = GLib.MainLoop()
GLib.io_add_watch(GLib.IOChannel.unix_new(sys.stdin.fileno()), GLib.IO_IN | GLib.IO_HUP, on_stdin)
loop.run()
