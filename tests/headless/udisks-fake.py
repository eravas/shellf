#!/usr/bin/env python3
"""A stand-in UDisks2 for the headless harness, on a *private* bus (never the host's: it
refuses to start without one). The shell reaches it through SHELLF_STORAGE_BUS; udisksctl
through DBUS_SYSTEM_BUS_ADDRESS.
  udisks-fake.py <events-log>
Owns org.freedesktop.UDisks2 and exports what the shell and `udisksctl unlock` use:
ObjectManager (GetManagedObjects, InterfacesAdded/Removed), Manager.Version, and per object
Block, Filesystem (Mount, Unmount), Encrypted (Unlock, Lock), Drive (PowerOff, Eject), with
PropertiesChanged on every change. Every call is appended to <events-log> as one JSON line
(a passphrase never is: only whether it was right). Commands on stdin, one per line:
  add <name> <kind> [label]   kind: stick | luks | card | disk | internal | ignored
  remove <name>               the device is pulled out
  busy <name> on|off          Unmount of <name> fails with DeviceBusy ("target is busy")
  quit
The LUKS passphrase is "correct horse".
"""
import json
import os
import sys
from gi.repository import Gio, GLib

LOG = sys.argv[1]
addr = os.environ.get("DBUS_SYSTEM_BUS_ADDRESS", "")
if not addr.strip() or "system_bus_socket" in addr:
    sys.exit("udisks-fake.py: DBUS_SYSTEM_BUS_ADDRESS must point at a private bus")
PASSPHRASE = b"correct horse"
ROOT = "/org/freedesktop/UDisks2"
U = "org.freedesktop.UDisks2."

TYPES = {
    "Block": {"Device": "ay", "PreferredDevice": "ay", "Drive": "o", "IdUsage": "s", "IdType": "s", "IdLabel": "s",
              "Size": "t", "HintIgnore": "b", "HintSystem": "b", "HintAuto": "b", "HintName": "s",
              "CryptoBackingDevice": "o", "ReadOnly": "b"},
    "Filesystem": {"MountPoints": "aay"},
    "Encrypted": {"CleartextDevice": "o"},
    "Drive": {"Removable": "b", "MediaRemovable": "b", "Ejectable": "b", "ConnectionBus": "s", "Media": "s",
              "MediaCompatibility": "as", "Optical": "b", "Vendor": "s", "Model": "s", "CanPowerOff": "b", "Size": "t"},
    "Manager": {"Version": "s"},
}
METHODS = {
    "Filesystem": '<method name="Mount"><arg name="options" type="a{sv}" direction="in"/><arg name="mount_path" type="s" direction="out"/></method>'
                  '<method name="Unmount"><arg name="options" type="a{sv}" direction="in"/></method>',
    "Encrypted": '<method name="Unlock"><arg name="passphrase" type="s" direction="in"/><arg name="options" type="a{sv}" direction="in"/>'
                 '<arg name="cleartext_device" type="o" direction="out"/></method>'
                 '<method name="Lock"><arg name="options" type="a{sv}" direction="in"/></method>',
    "Drive": '<method name="PowerOff"><arg name="options" type="a{sv}" direction="in"/></method>'
             '<method name="Eject"><arg name="options" type="a{sv}" direction="in"/></method>',
}


def iface_xml(short):
    props = "".join(f'<property name="{k}" type="{t}" access="read"/>' for k, t in TYPES[short].items())
    return f'<interface name="{U}{short}">{METHODS.get(short, "")}{props}</interface>'


INFOS = {s: Gio.DBusNodeInfo.new_for_xml(f"<node>{iface_xml(s)}</node>").interfaces[0] for s in TYPES}
OM = Gio.DBusNodeInfo.new_for_xml("""<node><interface name="org.freedesktop.DBus.ObjectManager">
 <method name="GetManagedObjects"><arg type="a{oa{sa{sv}}}" direction="out"/></method>
 <signal name="InterfacesAdded"><arg type="o"/><arg type="a{sa{sv}}"/></signal>
 <signal name="InterfacesRemoved"><arg type="o"/><arg type="as"/></signal></interface></node>""").interfaces[0]

conn = None
objects = {}   # path -> { short: {prop: python value} }
regs = {}      # path -> [registration ids]
busy = set()


def log(**ev):
    with open(LOG, "a") as f:
        f.write(json.dumps(ev) + "\n")


def variant(short, k, v):
    t = TYPES[short][k]
    if t == "ay":
        return GLib.Variant(t, v.encode() + b"\0")
    if t == "aay":
        return GLib.Variant(t, [m.encode() + b"\0" for m in v])
    return GLib.Variant(t, v)


def props_of(path, short):
    return {k: variant(short, k, v) for k, v in objects[path][short].items()}


def ifaces_variant(path):
    return {U + s: props_of(path, s) for s in objects[path]}


def emit(path, iface, signal, params):
    conn.emit_signal(None, path, iface, signal, params)


def set_prop(path, short, k, v):
    objects[path][short][k] = v
    emit(path, "org.freedesktop.DBus.Properties", "PropertiesChanged",
         GLib.Variant("(sa{sv}as)", (U + short, {k: variant(short, k, v)}, [])))


def export(path, ifaces):
    objects[path] = ifaces
    regs[path] = [conn.register_object(path, INFOS[s], on_call, on_get, None) for s in ifaces]
    if path != ROOT + "/Manager":
        emit(ROOT, "org.freedesktop.DBus.ObjectManager", "InterfacesAdded",
             GLib.Variant("(oa{sa{sv}})", (path, ifaces_variant(path))))


def unexport(path):
    if path not in objects:
        return
    names = [U + s for s in objects[path]]
    for r in regs.pop(path):
        conn.unregister_object(r)
    del objects[path]
    emit(ROOT, "org.freedesktop.DBus.ObjectManager", "InterfacesRemoved", GLib.Variant("(oas)", (path, names)))


def on_get(_c, _sender, path, iface, prop):
    return variant(iface[len(U):], prop, objects[path][iface[len(U):]][prop])


def block(dev, drive, **o):
    b = {"Device": dev, "PreferredDevice": dev, "Drive": drive, "IdUsage": "filesystem", "IdType": "vfat", "IdLabel": "",
         "Size": 16 * 10**9, "HintIgnore": False, "HintSystem": False, "HintAuto": True, "HintName": "",
         "CryptoBackingDevice": "/", "ReadOnly": False}
    b.update(o)
    return b


def drive(**o):
    d = {"Removable": True, "MediaRemovable": True, "Ejectable": True, "ConnectionBus": "usb", "Media": "",
         "MediaCompatibility": [], "Optical": False, "Vendor": "Test", "Model": "Stick", "CanPowerOff": True, "Size": 16 * 10**9}
    d.update(o)
    return d


def add(name, kind, label):
    dpath, bpath = f"{ROOT}/drives/{name}", f"{ROOT}/block_devices/{name}1"
    dev = f"/dev/{name}1"
    if kind == "internal":
        export(dpath, {"Drive": drive(Removable=False, MediaRemovable=False, Ejectable=False, ConnectionBus="", CanPowerOff=False)})
        export(bpath, {"Block": block(dev, dpath, IdLabel=label, HintSystem=True, HintAuto=False), "Filesystem": {"MountPoints": ["/home"]}})
    elif kind == "luks":
        export(dpath, {"Drive": drive(Model="Vault")})
        export(bpath, {"Block": block(dev, dpath, IdUsage="crypto", IdType="crypto_LUKS"), "Encrypted": {"CleartextDevice": "/"}})
    elif kind == "card":
        export(dpath, {"Drive": drive(ConnectionBus="sdio", Media="flash_sd", Model="SD")})
        export(bpath, {"Block": block(dev, dpath, IdLabel=label), "Filesystem": {"MountPoints": []}})
    elif kind == "disk":
        export(dpath, {"Drive": drive(Removable=False, MediaRemovable=False, Model="Disk")})
        export(bpath, {"Block": block(dev, dpath, IdLabel=label, IdType="ext4"), "Filesystem": {"MountPoints": []}})
    else:   # stick, ignored
        export(dpath, {"Drive": drive()})
        export(bpath, {"Block": block(dev, dpath, IdLabel=label, HintIgnore=(kind == "ignored")), "Filesystem": {"MountPoints": []}})
    log(ev="added", name=name, kind=kind)


def remove_drive(dpath):
    for p in [p for p, i in objects.items() if "Block" in i and i["Block"]["Drive"] == dpath]:
        enc = objects[p].get("Encrypted")
        if enc and enc["CleartextDevice"] != "/":
            unexport(enc["CleartextDevice"])
        unexport(p)
    unexport(dpath)


def on_call(_c, sender, path, iface, method, params, inv):
    short = iface[len(U):] if iface.startswith(U) else iface
    o = objects.get(path, {})
    dev = o.get("Block", {}).get("Device", path)
    err = lambda name, msg: (log(ev="call", method=f"{short}.{method}", path=path, error=name), inv.return_dbus_error(U + "Error." + name, msg))
    if iface == "org.freedesktop.DBus.ObjectManager":
        inv.return_value(GLib.Variant("(a{oa{sa{sv}}})", ({p: ifaces_variant(p) for p in objects if p != ROOT + "/Manager"},)))
        return
    if short == "Filesystem" and method == "Mount":
        if o["Filesystem"]["MountPoints"]:
            return err("AlreadyMounted", f"Device {dev} is already mounted")
        mp = f"/run/media/test/{o['Block']['IdLabel'] or o['Block']['Device'].split('/')[-1]}"
        set_prop(path, "Filesystem", "MountPoints", [mp])
        log(ev="call", method="Filesystem.Mount", path=path)
        inv.return_value(GLib.Variant("(s)", (mp,)))
    elif short == "Filesystem" and method == "Unmount":
        name = path.split("/")[-1].rstrip("1")
        backing = o["Block"]["CryptoBackingDevice"]
        bname = backing.split("/")[-1].rstrip("1") if backing != "/" else name
        if name in busy or bname in busy:
            return err("DeviceBusy", f"Error unmounting {dev}: target is busy")
        if not o["Filesystem"]["MountPoints"]:
            return err("NotMounted", f"Error unmounting {dev}: not mounted")
        set_prop(path, "Filesystem", "MountPoints", [])
        log(ev="call", method="Filesystem.Unmount", path=path)
        inv.return_value(None)
    elif short == "Encrypted" and method == "Unlock":
        passphrase, options = params.unpack()
        key = bytes(options.get("keyfile_contents", b"")) or passphrase.encode()
        if key != PASSPHRASE:
            log(ev="call", method="Encrypted.Unlock", path=path, right=False, via="keyfile" if "keyfile_contents" in options else "passphrase")
            return inv.return_dbus_error(U + "Error.Failed", f"Error unlocking {dev}: Failed to activate device: Operation not permitted")
        clear = f"{ROOT}/block_devices/dm_2d{len(objects)}"
        export(clear, {"Block": block("/dev/dm-0", "/", IdLabel="Vault", IdType="ext4", CryptoBackingDevice=path),
                       "Filesystem": {"MountPoints": []}})
        set_prop(path, "Encrypted", "CleartextDevice", clear)
        log(ev="call", method="Encrypted.Unlock", path=path, right=True, via="keyfile" if "keyfile_contents" in options else "passphrase")
        inv.return_value(GLib.Variant("(o)", (clear,)))
    elif short == "Encrypted" and method == "Lock":
        clear = o["Encrypted"]["CleartextDevice"]
        if clear != "/" and objects.get(clear, {}).get("Filesystem", {}).get("MountPoints"):
            return err("Failed", f"Error locking {dev}: the cleartext device is mounted")
        if clear != "/":
            unexport(clear)
        set_prop(path, "Encrypted", "CleartextDevice", "/")
        log(ev="call", method="Encrypted.Lock", path=path)
        inv.return_value(None)
    elif short == "Drive" and method in ("PowerOff", "Eject"):
        log(ev="call", method=f"Drive.{method}", path=path)
        inv.return_value(None)
        GLib.idle_add(lambda: (remove_drive(path), False)[1])
    else:
        inv.return_dbus_error("org.freedesktop.DBus.Error.UnknownMethod", f"{iface}.{method}")


def on_stdin(ch, _cond):
    line = ch.readline()
    if not line:
        loop.quit()
        return False
    w = line.split()
    if not w:
        return True
    if w[0] == "add":
        add(w[1], w[2], w[3] if len(w) > 3 else w[1].upper())
    elif w[0] == "remove":
        remove_drive(f"{ROOT}/drives/{w[1]}")
        log(ev="removed", name=w[1])
    elif w[0] == "busy":
        (busy.add if w[2] == "on" else busy.discard)(w[1])
        log(ev="busy", name=w[1], on=w[2] == "on")
    elif w[0] == "quit":
        loop.quit()
        return False
    return True


def on_bus(c, _name):
    global conn
    conn = c
    c.register_object(ROOT, OM, on_call, None, None)
    export(ROOT + "/Manager", {"Manager": {"Version": "2.12.0"}})


def on_name(_c, _name):
    log(ev="started")


loop = GLib.MainLoop()
Gio.bus_own_name(Gio.BusType.SYSTEM, "org.freedesktop.UDisks2", Gio.BusNameOwnerFlags.NONE, on_bus, on_name, lambda *a: loop.quit())
GLib.io_add_watch(GLib.IOChannel.unix_new(sys.stdin.fileno()), GLib.IO_IN | GLib.IO_HUP, on_stdin)
loop.run()
