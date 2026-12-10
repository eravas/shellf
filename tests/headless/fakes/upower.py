#!/usr/bin/env python3
"""A stand-in UPower and power-profiles-daemon for the headless harness, on a *private* bus (it
refuses to start without one), so tests see the same battery on every machine. One discharging
laptop battery at 63 %, profile balanced. Read only: the instances run dry.
  upower.py <ready-file>      Ends when stdin closes. On stdin: `charge <percent>`, `state <1 charging | 2 not>`.
"""
import os
import sys
from gi.repository import Gio, GLib

addr = os.environ.get("DBUS_SYSTEM_BUS_ADDRESS", "")
if not addr.strip() or "system_bus_socket" in addr:
    sys.exit("upower.py: DBUS_SYSTEM_BUS_ADDRESS must point at a private bus")
BAT = "/org/freedesktop/UPower/devices/battery_BAT0"
SHOWN = "/org/freedesktop/UPower/devices/DisplayDevice"
DEV = "org.freedesktop.UPower.Device"
PPD = "org.freedesktop.UPower.PowerProfiles"
device = lambda native: {
    "NativePath": ("s", native), "Vendor": ("s", "fake"), "Model": ("s", "fake"), "Serial": ("s", ""), "Type": ("u", 2),
    "PowerSupply": ("b", True), "HasHistory": ("b", False), "HasStatistics": ("b", False), "Online": ("b", False),
    "Energy": ("d", 25.2), "EnergyEmpty": ("d", 0.0), "EnergyFull": ("d", 40.0), "EnergyFullDesign": ("d", 42.0),
    "EnergyRate": ("d", 9.0), "Voltage": ("d", 11.4), "TimeToEmpty": ("x", 10080), "TimeToFull": ("x", 0),
    "Percentage": ("d", 63.0), "IsPresent": ("b", True), "State": ("u", 2), "IsRechargeable": ("b", True),
    "Capacity": ("d", 95.0), "Technology": ("u", 1), "WarningLevel": ("u", 1), "BatteryLevel": ("u", 1),
    "IconName": ("s", "battery-good-symbolic"), "UpdateTime": ("t", 0)}
profiles = [{"Profile": GLib.Variant("s", p), "Driver": GLib.Variant("s", "fake")} for p in ("power-saver", "balanced", "performance")]
objs = {
    "/org/freedesktop/UPower": ("org.freedesktop.UPower", {"DaemonVersion": ("s", "1.90"), "OnBattery": ("b", True),
                                                           "LidIsClosed": ("b", False), "LidIsPresent": ("b", True)}),
    BAT: (DEV, device("BAT0")),
    SHOWN: (DEV, device("")),
    "/org/freedesktop/UPower/PowerProfiles": (PPD, {
        "ActiveProfile": ("s", "balanced"), "PerformanceInhibited": ("s", ""), "PerformanceDegraded": ("s", ""),
        "Profiles": ("aa{sv}", profiles), "Actions": ("as", []), "ActiveProfileHolds": ("aa{sv}", [])}),
}
METHODS = """<method name="EnumerateDevices"><arg type="ao" direction="out"/></method>
 <method name="GetDisplayDevice"><arg type="o" direction="out"/></method>
 <method name="GetCriticalAction"><arg type="s" direction="out"/></method>
 <signal name="DeviceAdded"><arg type="o"/></signal><signal name="DeviceRemoved"><arg type="o"/></signal>"""


def call(_c, _s, _p, _i, method, _a, inv):
    inv.return_value({"EnumerateDevices": GLib.Variant("(ao)", ([BAT],)), "GetDisplayDevice": GLib.Variant("(o)", (SHOWN,)),
                      "GetCriticalAction": GLib.Variant("(s)", ("PowerOff",))}[method])


conn = Gio.DBusConnection.new_for_address_sync(addr, Gio.DBusConnectionFlags.AUTHENTICATION_CLIENT
                                               | Gio.DBusConnectionFlags.MESSAGE_BUS_CONNECTION, None, None)
for path, (iface, props) in objs.items():
    x = "".join(f'<property name="{k}" type="{t}" access="read"/>' for k, (t, _) in props.items())
    info = Gio.DBusNodeInfo.new_for_xml(f'<node><interface name="{iface}">{x}{METHODS if iface == "org.freedesktop.UPower" else ""}</interface></node>')
    conn.register_object(path, info.interfaces[0], call, lambda _c, _s, p, _i, k: GLib.Variant(*objs[p][1][k]), None)
loop = GLib.MainLoop()
owned = []


def own(_c, name):
    owned.append(name)
    if len(owned) == 2:
        open(sys.argv[1], "w").close()


for name in ("org.freedesktop.UPower", PPD):
    Gio.bus_own_name_on_connection(conn, name, Gio.BusNameOwnerFlags.NONE, own, lambda *_: loop.quit())


def command(stream, _cond):
    line = stream.readline()
    if not line:
        loop.quit()
        return False
    verb, _, arg = line.strip().partition(" ")
    changed = {"charge": ("Percentage", "d", float), "state": ("State", "u", int)}.get(verb)
    if changed:
        name, kind, of = changed
        for path in (BAT, SHOWN):
            objs[path][1][name] = (kind, of(arg))
            conn.emit_signal(None, path, "org.freedesktop.DBus.Properties", "PropertiesChanged",
                             GLib.Variant("(sa{sv}as)", (DEV, {name: GLib.Variant(kind, of(arg))}, [])))
    return True


GLib.io_add_watch(sys.stdin, GLib.IO_IN | GLib.IO_HUP, command)
loop.run()
