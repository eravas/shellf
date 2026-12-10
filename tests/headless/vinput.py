#!/usr/bin/env python3
"""One virtual pointer and one virtual keyboard for the headless harness, kept for a whole run.
Headless Sway has no input devices, and a new device per key press (wtype) moves the focus away
and back each time and loses keys; these stay.

  vinput.py <width> <height>      (commands on stdin; WAYLAND_DISPLAY from the env)
    click <x> <y> [left|right|middle]   move there (layout pixels) and click
    move <x> <y>
    wheel <x> <y> <notches>             notches > 0 up (away), < 0 down
    key <name>                          an X keysym name: Return, Tab, ISO_Left_Tab, Escape, a …
    type <text>                         printable ASCII
    quit

Speaks the Wayland wire protocol directly (no client library): wl_seat,
zwlr_virtual_pointer_manager_v1 and zwp_virtual_keyboard_manager_v1. Prints "ready" once both
exist, and "ok" after each command.
"""
import os
import socket
import struct
import sys
import tempfile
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
                sys.exit("vinput: wayland socket closed")
            buf += chunk
        obj, word = struct.unpack("<II", buf[:8])
        size, opcode = word >> 16, word & 0xFFFF
        while len(buf) < size:
            chunk = sock.recv(4096)
            if not chunk:
                sys.exit("vinput: wayland socket closed")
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
            sys.exit(f"vinput: wayland error {body!r}")


def roundtrip():
    cb = new_id()
    send(1, 0, struct.pack("<I", cb))  # wl_display.sync
    return read_events(cb)


registry = new_id()
send(1, 1, struct.pack("<I", registry))  # wl_display.get_registry
globs = roundtrip()
for need in ("wl_seat", "zwlr_virtual_pointer_manager_v1", "zwp_virtual_keyboard_manager_v1"):
    if need not in globs:
        sys.exit(f"vinput: compositor has no {need}")


def bind(iface, version):
    oid = new_id()
    send(registry, 0, struct.pack("<I", globs[iface][0]) + string(iface) + struct.pack("<II", version, oid))
    return oid


manager = bind("zwlr_virtual_pointer_manager_v1", 1)
pointer = new_id()
send(manager, 0, struct.pack("<II", 0, pointer))  # create_virtual_pointer(seat: null = default, id)

# The keyboard: one key per symbol, so no modifier is ever needed.
NAMED = ["Return", "Tab", "ISO_Left_Tab", "Escape", "Left", "Right", "Up", "Down", "Home", "End", "Delete", "BackSpace"]
SYMS = NAMED + [f"U{c:04X}" for c in range(0x20, 0x7F)]
CODE = {sym: i + 1 for i, sym in enumerate(SYMS)}          # evdev code; xkb's is 8 more
codes = "".join(f"<K{i}> = {i + 8};" for i in CODE.values())
keys = "".join(f"key <K{i}> {{[ {sym} ]}};" for sym, i in CODE.items())
KEYMAP = f"""xkb_keymap {{
xkb_keycodes "t" {{ minimum = 8; maximum = 255; {codes} }};
xkb_types "t" {{ include "complete" }};
xkb_compatibility "t" {{ include "complete" }};
xkb_symbols "t" {{ {keys} }};
}};
""".encode() + b"\0"
seat = bind("wl_seat", 1)
kb_manager = bind("zwp_virtual_keyboard_manager_v1", 1)
keyboard = new_id()
send(kb_manager, 0, struct.pack("<II", seat, keyboard))      # create_virtual_keyboard(seat, id)
with tempfile.TemporaryFile() as f:
    f.write(KEYMAP)
    f.flush()
    msg = struct.pack("<IIII", keyboard, (16 << 16) | 0, 1, len(KEYMAP))   # keymap(xkb_v1, fd, size)
    socket.send_fds(sock, [msg], [f.fileno()])
    roundtrip()
time.sleep(0.3)  # clients bind their pointer and keyboard once the seat gains the capabilities
print("ready", flush=True)

ms = lambda: int(time.monotonic() * 1000) & 0xFFFFFFFF


def tap(sym):
    for state in (1, 0):
        send(keyboard, 1, struct.pack("<III", ms(), CODE[sym], state))
        roundtrip()
        time.sleep(0.01)


def move(x, y):
    send(pointer, 1, struct.pack("<IIIII", ms(), x, y, W, H))    # motion_absolute
    send(pointer, 4)                                              # frame
    roundtrip()


for line in sys.stdin:
    cmd, _, rest = line.rstrip("\n").partition(" ")
    words = rest.split()
    if cmd == "quit":
        break
    if cmd == "key":
        tap(rest if rest in CODE else f"U{ord(rest):04X}")
    elif cmd == "type":
        for c in rest:
            tap(f"U{ord(c):04X}")
    elif cmd == "move":
        move(int(words[0]), int(words[1]))
    elif cmd == "click":
        move(int(words[0]), int(words[1]))
        time.sleep(0.15)
        for state in (1, 0):
            send(pointer, 2, struct.pack("<III", ms(), BUTTONS[words[2] if len(words) > 2 else "left"], state))
            send(pointer, 4)
            roundtrip()
            time.sleep(0.05)
    elif cmd == "wheel":
        move(int(words[0]), int(words[1]))
        time.sleep(0.15)
        n = int(words[2])
        for _ in range(abs(n)):
            d = -1 if n > 0 else 1   # Wayland: negative is up (away); Qt reports it as +120
            send(pointer, 5, struct.pack("<I", 0))                              # axis_source: wheel
            send(pointer, 7, struct.pack("<IIii", ms(), 0, d * 15 * 256, d))    # axis_discrete (vertical)
            send(pointer, 4)
            roundtrip()
            time.sleep(0.1)
    else:
        sys.exit(f"vinput: unknown command {cmd!r}")
    print("ok", flush=True)
