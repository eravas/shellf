#!/usr/bin/env python3
"""A scripted notification client for the headless harness (session bus).

  notify-client.py <events-log>

Listens for ActionInvoked and NotificationClosed and appends every event to <events-log>
as one JSON line. Reads commands from stdin, one per line:
  notify <json>   Notify; json: {app, replaces, icon, summary, body, actions: [id, label, ...],
                  hints: {urgency: 0-2, resident: bool, transient: bool}, timeout}; the
                  returned id is logged as {"ev": "id", "tag": <json.tag>, "id": N}
  close <id>      CloseNotification
  caps            GetCapabilities, logged
  quit            exit
"""
import json
import sys

from gi.repository import Gio, GLib

LOG = sys.argv[1]
bus = Gio.bus_get_sync(Gio.BusType.SESSION, None)
DEST, PATH, IFACE = "org.freedesktop.Notifications", "/org/freedesktop/Notifications", "org.freedesktop.Notifications"


def log(**ev):
    with open(LOG, "a") as f:
        f.write(json.dumps(ev) + "\n")


def on_signal(conn, sender, path, iface, name, params):
    p = params.unpack()
    if name == "ActionInvoked":
        log(ev="action", id=p[0], action=p[1])
    elif name == "NotificationClosed":
        log(ev="closed", id=p[0], reason=p[1])


def call(method, args, out, then):
    def done(conn, res):
        try:
            then(conn.call_finish(res).unpack())
        except GLib.Error as e:
            log(ev="error", method=method, error=e.message)
    bus.call(DEST, PATH, IFACE, method, args, GLib.VariantType(out), Gio.DBusCallFlags.NONE, 3000, None, done)


HINT_TYPES = {"urgency": "y", "resident": "b", "transient": "b", "desktop-entry": "s", "image-path": "s"}


def on_stdin(channel, cond):
    line = channel.readline()
    if not line or line.strip() == "quit":
        loop.quit()
        return False
    cmd, _, rest = line.strip().partition(" ")
    if cmd == "notify":
        n = json.loads(rest)
        hints = {k: GLib.Variant(HINT_TYPES[k], v) for k, v in n.get("hints", {}).items()}
        args = GLib.Variant("(susssasa{sv}i)", (n.get("app", "client"), n.get("replaces", 0), n.get("icon", ""),
                                                n.get("summary", ""), n.get("body", ""), n.get("actions", []),
                                                hints, n.get("timeout", -1)))
        call("Notify", args, "(u)", lambda r: log(ev="id", tag=n.get("tag", ""), id=r[0]))
    elif cmd == "close":
        call("CloseNotification", GLib.Variant("(u)", (int(rest),)), "()", lambda r: log(ev="close-sent", id=int(rest)))
    elif cmd == "caps":
        call("GetCapabilities", None, "(as)", lambda r: log(ev="caps", caps=r[0]))
    else:
        log(ev="bad-command", line=line.strip())
    return True


for sig in ("ActionInvoked", "NotificationClosed"):
    bus.signal_subscribe(None, IFACE, sig, PATH, None, Gio.DBusSignalFlags.NONE, on_signal)
log(ev="started")
loop = GLib.MainLoop()
GLib.io_add_watch(GLib.IOChannel.unix_new(sys.stdin.fileno()), GLib.IO_IN | GLib.IO_HUP, on_stdin)
loop.run()
