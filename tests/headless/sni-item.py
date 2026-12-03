#!/usr/bin/env python3
"""A test StatusNotifierItem for the headless harness. Never run on the live session bus
except by hand for a visual check (it registers a tray icon there until killed).

  sni-item.py <calls-log> [id]

Owns org.kde.StatusNotifierItem-<pid>-1, exports /StatusNotifierItem (solid red 22x22
IconPixmap, so no icon theme is needed) and a one-entry com.canonical.dbusmenu at /Menu.
Registers with the watcher whenever one appears (also if it's started first). Every
method call is appended to <calls-log> as one line. Reads commands from stdin:
  attention   Status = NeedsAttention (emits NewStatus)
  quit        exit
"""
import os
import sys

from gi.repository import Gio, GLib

LOG, ITEM_ID = sys.argv[1], (sys.argv[2] if len(sys.argv) > 2 else "shellf-test")
NAME = f"org.kde.StatusNotifierItem-{os.getpid()}-1"
W = H = 22
PIXELS = bytes([0xFF, 0xFF, 0x00, 0x00]) * (W * H)  # ARGB32, network byte order: opaque red

SNI_XML = """<node><interface name="org.kde.StatusNotifierItem">
 <property name="Category" type="s" access="read"/><property name="Id" type="s" access="read"/>
 <property name="Title" type="s" access="read"/><property name="Status" type="s" access="read"/>
 <property name="IconName" type="s" access="read"/><property name="IconPixmap" type="a(iiay)" access="read"/>
 <property name="ItemIsMenu" type="b" access="read"/><property name="Menu" type="o" access="read"/>
 <property name="ToolTip" type="(sa(iiay)ss)" access="read"/>
 <method name="Activate"><arg type="i" direction="in"/><arg type="i" direction="in"/></method>
 <method name="SecondaryActivate"><arg type="i" direction="in"/><arg type="i" direction="in"/></method>
 <method name="ContextMenu"><arg type="i" direction="in"/><arg type="i" direction="in"/></method>
 <method name="Scroll"><arg type="i" direction="in"/><arg type="s" direction="in"/></method>
 <signal name="NewStatus"><arg type="s"/></signal><signal name="NewIcon"/><signal name="NewTitle"/>
</interface></node>"""

MENU_XML = """<node><interface name="com.canonical.dbusmenu">
 <property name="Version" type="u" access="read"/><property name="TextDirection" type="s" access="read"/>
 <property name="Status" type="s" access="read"/><property name="IconThemePath" type="as" access="read"/>
 <method name="GetLayout"><arg type="i" direction="in"/><arg type="i" direction="in"/><arg type="as" direction="in"/>
  <arg type="u" direction="out"/><arg type="(ia{sv}av)" direction="out"/></method>
 <method name="GetGroupProperties"><arg type="ai" direction="in"/><arg type="as" direction="in"/>
  <arg type="a(ia{sv})" direction="out"/></method>
 <method name="GetProperty"><arg type="i" direction="in"/><arg type="s" direction="in"/><arg type="v" direction="out"/></method>
 <method name="Event"><arg type="i" direction="in"/><arg type="s" direction="in"/><arg type="v" direction="in"/><arg type="u" direction="in"/></method>
 <method name="EventGroup"><arg type="a(isvu)" direction="in"/><arg type="ai" direction="out"/></method>
 <method name="AboutToShow"><arg type="i" direction="in"/><arg type="b" direction="out"/></method>
 <method name="AboutToShowGroup"><arg type="ai" direction="in"/><arg type="ai" direction="out"/><arg type="ai" direction="out"/></method>
 <signal name="LayoutUpdated"><arg type="u"/><arg type="i"/></signal>
 <signal name="ItemsPropertiesUpdated"><arg type="a(ia{sv})"/><arg type="a(ia{sa})"/></signal>
</interface></node>"""

state = {"status": "Active"}
bus = Gio.bus_get_sync(Gio.BusType.SESSION, None)


def log(line):
    with open(LOG, "a") as f:
        f.write(line + "\n")


ITEM_PROPS = {
    "Category": lambda: GLib.Variant("s", "ApplicationStatus"),
    "Id": lambda: GLib.Variant("s", ITEM_ID),
    "Title": lambda: GLib.Variant("s", "shellf test item"),
    "Status": lambda: GLib.Variant("s", state["status"]),
    "IconName": lambda: GLib.Variant("s", ""),
    "IconPixmap": lambda: GLib.Variant("a(iiay)", [(W, H, PIXELS)]),
    "ItemIsMenu": lambda: GLib.Variant("b", False),
    "Menu": lambda: GLib.Variant("o", "/Menu"),
    "ToolTip": lambda: GLib.Variant("(sa(iiay)ss)", ("", [], "shellf test", "")),
}
MENU_PROPS = {
    "Version": lambda: GLib.Variant("u", 3),
    "TextDirection": lambda: GLib.Variant("s", "ltr"),
    "Status": lambda: GLib.Variant("s", "normal"),
    "IconThemePath": lambda: GLib.Variant("as", []),
}
ENTRY = {"label": GLib.Variant("s", "Test entry"), "enabled": GLib.Variant("b", True), "visible": GLib.Variant("b", True)}


def item_call(conn, sender, path, iface, method, params, inv):
    log(f"{method} {' '.join(str(p) for p in params.unpack())}".strip())
    inv.return_value(None)


def menu_call(conn, sender, path, iface, method, params, inv):
    log(f"menu.{method}")
    if method == "GetLayout":
        child = GLib.Variant("(ia{sv}av)", (1, ENTRY, []))
        root = (0, {"children-display": GLib.Variant("s", "submenu")}, [child])
        inv.return_value(GLib.Variant("(u(ia{sv}av))", (1, root)))
    elif method == "GetGroupProperties":
        ids = params.unpack()[0]
        inv.return_value(GLib.Variant("(a(ia{sv}))", ([(i, ENTRY if i == 1 else {}) for i in ids],)))
    elif method == "GetProperty":
        i, name = params.unpack()
        inv.return_value(GLib.Variant("(v)", (ENTRY.get(name, GLib.Variant("s", "")) if i == 1 else GLib.Variant("s", ""),)))
    elif method == "Event":
        inv.return_value(None)
    elif method == "EventGroup":
        inv.return_value(GLib.Variant("(ai)", ([],)))
    elif method == "AboutToShow":
        inv.return_value(GLib.Variant("(b)", (False,)))
    elif method == "AboutToShowGroup":
        inv.return_value(GLib.Variant("(aiai)", ([], [])))
    else:
        inv.return_dbus_error("org.freedesktop.DBus.Error.UnknownMethod", method)


def getter(table):
    return lambda conn, sender, path, iface, prop: table[prop]()


item_info = Gio.DBusNodeInfo.new_for_xml(SNI_XML).interfaces[0]
menu_info = Gio.DBusNodeInfo.new_for_xml(MENU_XML).interfaces[0]
bus.register_object("/StatusNotifierItem", item_info, item_call, getter(ITEM_PROPS), None)
bus.register_object("/Menu", menu_info, menu_call, getter(MENU_PROPS), None)
Gio.bus_own_name_on_connection(bus, NAME, Gio.BusNameOwnerFlags.NONE, None, None)


def register(*_):
    try:
        bus.call_sync("org.kde.StatusNotifierWatcher", "/StatusNotifierWatcher", "org.kde.StatusNotifierWatcher",
                      "RegisterStatusNotifierItem", GLib.Variant("(s)", (NAME,)), None, Gio.DBusCallFlags.NONE, 2000, None)
        log("registered")
    except GLib.Error as e:
        log(f"register failed: {e.message}")


Gio.bus_watch_name_on_connection(bus, "org.kde.StatusNotifierWatcher", Gio.BusNameWatcherFlags.NONE, register, None)


def on_stdin(channel, cond):
    line = channel.readline()
    if not line or line.strip() == "quit":
        loop.quit()
        return False
    if line.strip() == "attention":
        state["status"] = "NeedsAttention"
        bus.emit_signal(None, "/StatusNotifierItem", "org.kde.StatusNotifierItem", "NewStatus", GLib.Variant("(s)", ("NeedsAttention",)))
    return True


GLib.io_add_watch(GLib.IOChannel.unix_new(sys.stdin.fileno()), GLib.PRIORITY_DEFAULT, GLib.IO_IN | GLib.IO_HUP, on_stdin)
loop = GLib.MainLoop()
log("started")
loop.run()
