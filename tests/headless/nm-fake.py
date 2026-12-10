#!/usr/bin/env python3
"""A stand-in NetworkManager for the headless harness, on a *private* bus (never the host's: it
refuses to start without one; Quickshell follows DBUS_SYSTEM_BUS_ADDRESS).
  nm-fake.py <events-log>
One Wi-Fi device, connected to "Home". Exports what Quickshell.Networking 0.3.2 reads and calls.
The password of every network is "correct horse"; any other fails as a real one does (device
state Failed, reason no-secrets), and the profile AddAndActivateConnection made stays behind.
Every call is appended to <events-log> as one JSON line (a password never is: only whether it
was right). Ends when stdin closes.
"""
import json
import os
import sys
from gi.repository import Gio, GLib

LOG = sys.argv[1]
addr = os.environ.get("DBUS_SYSTEM_BUS_ADDRESS", "")
if not addr.strip() or "system_bus_socket" in addr:
    sys.exit("nm-fake.py: DBUS_SYSTEM_BUS_ADDRESS must point at a private bus")
PASSWORD = "correct horse"
N = "org.freedesktop.NetworkManager"
ROOT = "/org/freedesktop/NetworkManager"
DEV = ROOT + "/Devices/1"
PSK, EAP, SAE = 0x188, 0x288, 0x488   # RsnFlags: CCMP with each key management

IFACES = {
    N: ({"WirelessEnabled": "b", "WirelessHardwareEnabled": "b", "Connectivity": "u", "ConnectivityCheckAvailable": "b",
         "ConnectivityCheckEnabled": "b"},
        {"GetAllDevices": ("", "ao"), "GetDevices": ("", "ao"), "CheckConnectivity": ("", "u"),
         "ActivateConnection": ("ooo", "o"), "AddAndActivateConnection": ("a{sa{sv}}oo", "oo")}, {}),
    N + ".Device": ({"Interface": "s", "HwAddress": "s", "Managed": "b", "State": "u", "Autoconnect": "b", "DeviceType": "u",
                     "AvailableConnections": "ao", "ActiveConnection": "o", "InterfaceFlags": "u"},
                    {"Disconnect": ("", "")}, {"StateChanged": "uuu"}),
    N + ".Device.Wireless": ({"LastScan": "x", "WirelessCapabilities": "u", "ActiveAccessPoint": "o", "Mode": "u"},
                             {"GetAllAccessPoints": ("", "ao"), "RequestScan": ("a{sv}", "")}, {}),
    N + ".AccessPoint": ({"Ssid": "ay", "Strength": "y", "Flags": "u", "WpaFlags": "u", "RsnFlags": "u", "Mode": "u"}, {}, {}),
    N + ".Settings.Connection": ({"Unsaved": "b"}, {"GetSettings": ("", "a{sa{sv}}"), "Update": ("a{sa{sv}}", ""),
                                                   "Delete": ("", ""), "ClearSecrets": ("", "")}, {"Updated": ""}),
    N + ".Connection.Active": ({"Connection": "o", "State": "u"}, {}, {"StateChanged": "uu"}),
}


def split(sig):
    out = []
    while sig:
        t = GLib.VariantType.new(next(sig[:i] for i in range(1, len(sig) + 1) if GLib.VariantType.string_is_valid(sig[:i])))
        out.append(t.dup_string())
        sig = sig[len(out[-1]):]
    return out


def info(name):
    props, methods, signals = IFACES[name]
    x = "".join(f'<property name="{k}" type="{t}" access="readwrite"/>' for k, t in props.items())
    for m, (i, o) in methods.items():
        x += f'<method name="{m}">' + "".join(f'<arg type="{t}" direction="in"/>' for t in split(i)) \
            + "".join(f'<arg type="{t}" direction="out"/>' for t in split(o)) + "</method>"
    for s, a in signals.items():
        x += f'<signal name="{s}">' + "".join(f'<arg type="{t}"/>' for t in split(a)) + "</signal>"
    return Gio.DBusNodeInfo.new_for_xml(f'<node><interface name="{name}">{x}</interface></node>').interfaces[0]


INFOS = {k: info(k) for k in IFACES}
conn = None
objects, regs, profiles = {}, {}, {}   # path -> {iface: props}; path -> ids; path -> {ssid, right}
serial = 0
aps = {}


def log(**ev):
    with open(LOG, "a") as f:
        f.write(json.dumps(ev) + "\n")


def export(path, **by):
    objects[path] = {k: v for k, v in by["ifaces"].items()}
    regs[path] = [conn.register_object(path, INFOS[i], call, get, put) for i in objects[path]]


def drop(path):
    for r in regs.pop(path, []):
        conn.unregister_object(r)
    objects.pop(path, None)


def get(_c, _s, path, iface, prop):
    return GLib.Variant(IFACES[iface][0][prop], objects[path][iface][prop])


def put(_c, _s, path, iface, prop, value):
    log(ev="set", prop=prop, value=value.unpack())
    change(path, iface, **{prop: value.unpack()})
    return True


def change(path, iface, **kv):
    objects[path][iface].update(kv)
    conn.emit_signal(None, path, "org.freedesktop.DBus.Properties", "PropertiesChanged", GLib.Variant(
        "(sa{sv}as)", (iface, {k: GLib.Variant(IFACES[iface][0][k], v) for k, v in kv.items()}, [])))


def dev_state(new, reason):
    old = objects[DEV][N + ".Device"]["State"]
    conn.emit_signal(None, DEV, N + ".Device", "StateChanged", GLib.Variant("(uuu)", (new, old, reason)))
    change(DEV, N + ".Device", State=new)


def available():
    change(DEV, N + ".Device", AvailableConnections=list(profiles))


def profile(ssid, right):
    global serial
    serial += 1
    p = f"{ROOT}/Settings/{serial}"
    profiles[p] = {"ssid": ssid, "right": right}
    export(p, ifaces={N + ".Settings.Connection": {"Unsaved": False}})
    return p


def finish(active, prof):
    if active not in objects:
        return False
    if prof in profiles and profiles[prof]["right"]:
        change(active, N + ".Connection.Active", State=2)
        change(DEV, N + ".Device.Wireless", ActiveAccessPoint=aps[profiles[prof]["ssid"]])
        dev_state(100, 0)
    else:
        dev_state(120, 7)   # Failed, no-secrets
        conn.emit_signal(None, active, N + ".Connection.Active", "StateChanged", GLib.Variant("(uu)", (4, 3)))
        change(active, N + ".Connection.Active", State=4)
        GLib.timeout_add(100, down, active)
    return False


def down(active):
    if active in objects:
        change(DEV, N + ".Device", ActiveConnection="/")
        drop(active)
        dev_state(30, 0)
    return False


def activate(prof):
    global serial
    old = objects[DEV][N + ".Device"]["ActiveConnection"]
    serial += 1
    a = f"{ROOT}/ActiveConnection/{serial}"
    export(a, ifaces={N + ".Connection.Active": {"Connection": prof, "State": 1}})
    change(DEV, N + ".Device.Wireless", ActiveAccessPoint="/")
    change(DEV, N + ".Device", ActiveConnection=a)
    if old != "/":
        drop(old)
    dev_state(50, 0)
    GLib.timeout_add(1200, finish, a, prof)
    return a


def call(_c, _s, path, iface, method, args, inv):
    a = args.unpack()

    def ok(sig="()", val=()):
        inv.return_value(GLib.Variant(sig, val))
    if method in ("GetAllDevices", "GetDevices"):
        ok("(ao)", ([DEV],))
    elif method == "CheckConnectivity":
        ok("(u)", (4,))
    elif method == "GetAllAccessPoints":
        ok("(ao)", (list(aps.values()),))
    elif method == "AddAndActivateConnection":
        ssid = next(s for s, p in aps.items() if p == a[2])
        psk = a[0].get("802-11-wireless-security", {}).get("psk")
        secure = objects[a[2]][N + ".AccessPoint"]["RsnFlags"] != 0
        log(ev="add", ssid=ssid, right=psk == PASSWORD, length_ok=psk is None or len(psk) >= 8)
        if psk is not None and len(psk) < 8:
            inv.return_dbus_error(N + ".InvalidProperty", "802-11-wireless-security.psk: property is invalid")
            return
        p = profile(ssid, not secure or psk == PASSWORD)
        available()
        ok("(oo)", (p, activate(p)))
    elif method == "ActivateConnection":
        log(ev="activate", ssid=profiles[a[0]]["ssid"])
        ok("(o)", (activate(a[0]),))
    elif method == "GetSettings":
        s = profiles[path]["ssid"]
        ok("(a{sa{sv}})", ({"connection": {"id": GLib.Variant("s", s), "uuid": GLib.Variant("s", path), "timestamp": GLib.Variant("t", 1)},
                            "802-11-wireless": {"ssid": GLib.Variant("ay", s.encode()), "mode": GLib.Variant("s", "infrastructure")}},))
    elif method == "Update":
        right = a[0].get("802-11-wireless-security", {}).get("psk") == PASSWORD
        profiles[path]["right"] = right
        log(ev="update", ssid=profiles[path]["ssid"], right=right)
        ok()
    elif method == "Delete":
        log(ev="delete", ssid=profiles[path]["ssid"])
        ok()
        profiles.pop(path)
        act = objects[DEV][N + ".Device"]["ActiveConnection"]
        if act != "/" and objects[act][N + ".Connection.Active"]["Connection"] == path:
            down(act)
        available()
        drop(path)
    elif method == "Disconnect":
        log(ev="disconnect")
        ok()
        down(objects[DEV][N + ".Device"]["ActiveConnection"])
    else:
        ok()


def start(c, _name):
    global conn
    conn = c
    for i, (ssid, strength, rsn) in enumerate([("Home", 82, PSK), ("Neighbour", 55, PSK), ("Cafe", 64, 0), ("Corp", 40, EAP),
                                               ("New-WPA3", 70, SAE), ("Stale", 60, PSK)]):
        aps[ssid] = f"{ROOT}/AccessPoint/{i + 1}"
        export(aps[ssid], ifaces={N + ".AccessPoint": {"Ssid": ssid.encode(), "Strength": strength, "Flags": 1 if rsn else 0,
                                                       "WpaFlags": 0, "RsnFlags": rsn, "Mode": 2}})
    home = profile("Home", True)
    profile("Stale", False)
    act = f"{ROOT}/ActiveConnection/900"
    export(act, ifaces={N + ".Connection.Active": {"Connection": home, "State": 2}})
    export(DEV, ifaces={
        N + ".Device": {"Interface": "wlfake0", "HwAddress": "02:00:00:00:00:01", "Managed": True, "State": 100, "Autoconnect": True,
                        "DeviceType": 2, "AvailableConnections": list(profiles), "ActiveConnection": act, "InterfaceFlags": 0x10003},
        N + ".Device.Wireless": {"LastScan": 1, "WirelessCapabilities": 63, "ActiveAccessPoint": aps["Home"], "Mode": 2}})
    export(ROOT, ifaces={N: {"WirelessEnabled": True, "WirelessHardwareEnabled": True, "Connectivity": 4,
                             "ConnectivityCheckAvailable": True, "ConnectivityCheckEnabled": True}})


loop = GLib.MainLoop()
c = Gio.DBusConnection.new_for_address_sync(addr, Gio.DBusConnectionFlags.AUTHENTICATION_CLIENT
                                            | Gio.DBusConnectionFlags.MESSAGE_BUS_CONNECTION, None, None)
start(c, None)
Gio.bus_own_name_on_connection(c, N, Gio.BusNameOwnerFlags.NONE, lambda *_: log(ev="started"), lambda *_: loop.quit())
GLib.io_add_watch(sys.stdin, GLib.IO_IN | GLib.IO_HUP, lambda s, _c: bool(s.readline()) or loop.quit())
loop.run()
