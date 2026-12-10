#!/usr/bin/env python3
"""A stand-in BlueZ for the headless harness, on a *private* bus (never the host's: it refuses to
start without one; Quickshell follows DBUS_SYSTEM_BUS_ADDRESS). One powered adapter and five
paired devices, read only: the instances run dry, so nothing is asked of it.
  bluez-fake.py <ready-file>      Ends when stdin closes. On stdin: `unplug` takes the adapter away,
`unpair` the devices; `power off` and `power on` switch the adapter.
"""
import os
import sys
from gi.repository import Gio, GLib

addr = os.environ.get("DBUS_SYSTEM_BUS_ADDRESS", "")
if not addr.strip() or "system_bus_socket" in addr:
    sys.exit("bluez-fake.py: DBUS_SYSTEM_BUS_ADDRESS must point at a private bus")
A = "/org/bluez/hci0"
ADAPTER = {"Address": ("s", "02:00:00:00:00:00"), "Name": ("s", "fake"), "Alias": ("s", "fake"), "Powered": ("b", True),
           "PowerState": ("s", "on"), "Discoverable": ("b", False), "DiscoverableTimeout": ("u", 0), "Discovering": ("b", False),
           "Pairable": ("b", True), "PairableTimeout": ("u", 0)}
DEVICES = [("Sony WH-1000XM5", True, 84), ("Corne Choc v4", True, 91), ("MX Master 3S", False, None),
           ("Tome E-Reader", False, 40), ("Pixel 9", False, None)]
objs = {A: {"org.bluez.Adapter1": ADAPTER}}
for i, (name, on, bat) in enumerate(DEVICES):
    mac = f"02:00:00:00:01:{i:02X}"
    o = {"org.bluez.Device1": {"Address": ("s", mac), "Name": ("s", name), "Alias": ("s", name), "Icon": ("s", "audio-headset"),
                               "Paired": ("b", True), "Bonded": ("b", True), "Connected": ("b", on), "Trusted": ("b", True),
                               "Blocked": ("b", False), "WakeAllowed": ("b", False), "Adapter": ("o", A)}}
    if bat is not None:
        o["org.bluez.Battery1"] = {"Percentage": ("y", bat)}
    objs[f"{A}/dev_{mac.replace(':', '_')}"] = o


def node(iface, props):
    x = "".join(f'<property name="{k}" type="{t}" access="readwrite"/>' for k, (t, _) in props.items())
    return Gio.DBusNodeInfo.new_for_xml(f'<node><interface name="{iface}">{x}</interface></node>').interfaces[0]


OM = Gio.DBusNodeInfo.new_for_xml("""<node><interface name="org.freedesktop.DBus.ObjectManager">
 <method name="GetManagedObjects"><arg type="a{oa{sa{sv}}}" direction="out"/></method>
 <signal name="InterfacesAdded"><arg type="o"/><arg type="a{sa{sv}}"/></signal>
 <signal name="InterfacesRemoved"><arg type="o"/><arg type="as"/></signal></interface></node>""").interfaces[0]


def managed(_c, _s, _p, _i, _m, _a, inv):
    inv.return_value(GLib.Variant("(a{oa{sa{sv}}})", ({p: {i: {k: GLib.Variant(t, v) for k, (t, v) in d.items()} for i, d in o.items()}
                                                       for p, o in objs.items()},)))


conn = Gio.DBusConnection.new_for_address_sync(addr, Gio.DBusConnectionFlags.AUTHENTICATION_CLIENT
                                               | Gio.DBusConnectionFlags.MESSAGE_BUS_CONNECTION, None, None)
conn.register_object("/", OM, managed, None, None)
for path, o in objs.items():
    for iface, props in o.items():
        conn.register_object(path, node(iface, props), None,
                             lambda _c, _s, p, i, k: GLib.Variant(objs[p][i][k][0], objs[p][i][k][1]), lambda *_: True)
loop = GLib.MainLoop()
Gio.bus_own_name_on_connection(conn, "org.bluez", Gio.BusNameOwnerFlags.NONE, lambda *_: open(sys.argv[1], "w").close(), lambda *_: loop.quit())


def command(stream, _cond):
    line = stream.readline()
    if not line:
        loop.quit()
        return False
    if line.strip() == "unplug":
        for p in sorted(objs, reverse=True):
            conn.emit_signal(None, "/", "org.freedesktop.DBus.ObjectManager", "InterfacesRemoved", GLib.Variant("(oas)", (p, list(objs[p]))))
        objs.clear()
    if line.strip() == "unpair":
        for p in [x for x in objs if x != A]:
            conn.emit_signal(None, "/", "org.freedesktop.DBus.ObjectManager", "InterfacesRemoved", GLib.Variant("(oas)", (p, list(objs.pop(p)))))
    if line.startswith("power "):
        on = line.split()[1] == "on"
        ADAPTER["Powered"], ADAPTER["PowerState"] = ("b", on), ("s", "on" if on else "off")
        conn.emit_signal(None, A, "org.freedesktop.DBus.Properties", "PropertiesChanged", GLib.Variant("(sa{sv}as)", (
            "org.bluez.Adapter1", {k: GLib.Variant(*ADAPTER[k]) for k in ("Powered", "PowerState")}, [])))
    return True


GLib.io_add_watch(sys.stdin, GLib.IO_IN | GLib.IO_HUP, command)
loop.run()
