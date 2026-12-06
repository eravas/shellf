#!/usr/bin/env python3
"""A virtual pointer for the headless harness: real clicks under headless Sway, which has
no input devices (so its seat has no pointer and `seat … cursor press` reaches nobody).

  vpointer.py <width> <height>      (reads commands on stdin; WAYLAND_DISPLAY from the env)
    click <x> <y> [left|right|middle]   move there (absolute, in layout pixels) and click
    move <x> <y>                        move pointer there (absolute, in layout pixels)
    drag <x1> <y1> <x2> <y2> [steps]   press at 1, move to 2 in steps (default 10), release
    wheel <x> <y> <notches>            move there, then scroll: notches > 0 up (away), < 0 down
    quit

Speaks the Wayland wire protocol directly (no client library): binds wl_seat and
zwlr_virtual_pointer_manager_v1 (wlr-protocols, version 1), creates one virtual pointer
and sends motion_absolute / button / axis / frame. Prints "ready" once the pointer exists,
and "ok" after each command.
"""
import os
import socket
import struct
import sys
import time

W, H = int(sys.argv[1]), int(sys.argv[2])
BUTTONS = {"left": 0x110, "right": 0x111, "middle": 0x112}  # linux/input-event-codes.h

sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
sock.connect(os.path.join(os.environ["XDG_RUNTIME_DIR"], os.environ["WAYLAND_DISPLAY"]))
next_id = [2]  # 1 is wl_display


def new_id():
    next_id[0] += 1
    return next_id[0] - 1


def string(s):
    b = s.encode() + b"\0"
    return struct.pack("<I", len(b)) + b + b"\0" * (-len(b) % 4)


def send(obj, opcode, payload=b""):
    sock.sendall(struct.pack("<II", obj, (8 + len(payload)) << 16 | opcode) + payload)


buf = b""


def read_events(until_callback):
    """Read events until wl_callback `until_callback` fires done; return registry globals."""
    global buf
    globals_ = {}
    while True:
        while len(buf) < 8:
            chunk = sock.recv(4096)
            if not chunk:
                sys.exit("vpointer: wayland socket closed")
            buf += chunk
        obj, word = struct.unpack("<II", buf[:8])
        size, opcode = word >> 16, word & 0xFFFF
        while len(buf) < size:
            chunk = sock.recv(4096)
            if not chunk:
                sys.exit("vpointer: wayland socket closed")
            buf += chunk
        body, buf = buf[8:size], buf[size:]
        if obj == until_callback and opcode == 0:
            return globals_
        if obj == registry and opcode == 0:  # wl_registry.global(name, interface, version)
            name, = struct.unpack("<I", body[:4])
            n, = struct.unpack("<I", body[4:8])
            iface = body[8:8 + n - 1].decode()
            version, = struct.unpack("<I", body[8 + ((n + 3) & ~3):12 + ((n + 3) & ~3)])
            globals_[iface] = (name, version)
        if obj == 1 and opcode == 0:  # wl_display.error
            sys.exit(f"vpointer: wayland error {body!r}")


def roundtrip():
    cb = new_id()
    send(1, 0, struct.pack("<I", cb))  # wl_display.sync
    return read_events(cb)


registry = new_id()
send(1, 1, struct.pack("<I", registry))  # wl_display.get_registry
globs = roundtrip()
if "zwlr_virtual_pointer_manager_v1" not in globs:
    sys.exit("vpointer: compositor has no zwlr_virtual_pointer_manager_v1")


def bind(iface, version):
    oid = new_id()
    send(registry, 0, struct.pack("<I", globs[iface][0]) + string(iface) + struct.pack("<II", version, oid))
    return oid


manager = bind("zwlr_virtual_pointer_manager_v1", 1)
pointer = new_id()
send(manager, 0, struct.pack("<II", 0, pointer))  # create_virtual_pointer(seat: null = default, id)
roundtrip()
time.sleep(0.5)  # clients bind their wl_pointer once the seat gains the capability
print("ready", flush=True)

ms = lambda: int(time.monotonic() * 1000) & 0xFFFFFFFF
for line in sys.stdin:
    words = line.split()
    if not words or words[0] == "quit":
        break
    if words[0] == "click":
        x, y = int(words[1]), int(words[2])
        button = BUTTONS[words[3] if len(words) > 3 else "left"]
        send(pointer, 1, struct.pack("<IIIII", ms(), x, y, W, H))  # motion_absolute
        send(pointer, 4)                                            # frame (no args)
        roundtrip()
        time.sleep(0.15)
        send(pointer, 2, struct.pack("<III", ms(), button, 1))     # button pressed
        send(pointer, 4)
        roundtrip()
        time.sleep(0.05)
        send(pointer, 2, struct.pack("<III", ms(), button, 0))     # released
        send(pointer, 4)
        roundtrip()
        print("ok", flush=True)
    elif words[0] == "move":
        x, y = int(words[1]), int(words[2])
        send(pointer, 1, struct.pack("<IIIII", ms(), x, y, W, H))
        send(pointer, 4)
        roundtrip()
        print("ok", flush=True)
    elif words[0] == "drag":
        x1, y1, x2, y2 = (int(w) for w in words[1:5])
        steps = int(words[5]) if len(words) > 5 else 10
        def move(x, y):
            send(pointer, 1, struct.pack("<IIIII", ms(), x, y, W, H))
            send(pointer, 4)
            roundtrip()
        move(x1, y1)
        time.sleep(0.15)
        send(pointer, 2, struct.pack("<III", ms(), 0x110, 1))
        send(pointer, 4)
        roundtrip()
        for i in range(1, steps + 1):
            time.sleep(0.04)
            move(x1 + (x2 - x1) * i // steps, y1 + (y2 - y1) * i // steps)
        time.sleep(0.05)
        send(pointer, 2, struct.pack("<III", ms(), 0x110, 0))
        send(pointer, 4)
        roundtrip()
        print("ok", flush=True)
    elif words[0] == "wheel":
        x, y, n = int(words[1]), int(words[2]), int(words[3])
        send(pointer, 1, struct.pack("<IIIII", ms(), x, y, W, H))
        send(pointer, 4)
        roundtrip()
        time.sleep(0.15)
        for _ in range(abs(n)):
            d = -1 if n > 0 else 1   # Wayland: negative is up (away); Qt reports it as +120
            send(pointer, 5, struct.pack("<I", 0))                                      # axis_source: wheel
            send(pointer, 7, struct.pack("<IIii", ms(), 0, d * 15 * 256, d))            # axis_discrete (vertical)
            send(pointer, 4)
            roundtrip()
            time.sleep(0.1)
        print("ok", flush=True)
