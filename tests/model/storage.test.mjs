import { test } from "node:test";
import assert from "node:assert/strict";
import { parse, bytesToString } from "../../model/gvariant.mjs";
import { volumes, kindOf, humanSize, reason } from "../../model/udisks.mjs";
import * as storage from "../../contract/storage.mjs";

// ---- GVariant text (gdbus's printing; written in its style, not copied from a machine)
test("gvariant: the shapes gdbus prints", () => {
  const t = `({objectpath '/org/freedesktop/UDisks2/block_devices/sdb1': {'org.freedesktop.UDisks2.Block': {'Device': <b'/dev/sdb1'>, ` +
    `'Size': <uint64 15931539456>, 'HintAuto': <true>, 'IdLabel': <'PHOTOS'>, 'Symlinks': <@aay []>, 'Drive': <objectpath '/org/freedesktop/UDisks2/drives/Stick'>}, ` +
    `'org.freedesktop.UDisks2.Filesystem': {'MountPoints': <[b'/run/media/me/PHOTOS']>, 'Size': <uint64 0>}}, ` +
    `objectpath '/x': @a{sa{sv}} {}},)`;
  const v = parse(t);
  assert.equal(v.length, 1);
  const b = v[0]["/org/freedesktop/UDisks2/block_devices/sdb1"]["org.freedesktop.UDisks2.Block"];
  assert.deepEqual([b.Device, b.Size, b.HintAuto, b.IdLabel, b.Symlinks, b.Drive],
    ["/dev/sdb1", 15931539456, true, "PHOTOS", [], "/org/freedesktop/UDisks2/drives/Stick"]);
  assert.deepEqual(v[0]["/x"], {});
  assert.deepEqual(v[0]["/org/freedesktop/UDisks2/block_devices/sdb1"]["org.freedesktop.UDisks2.Filesystem"].MountPoints, ["/run/media/me/PHOTOS"]);
});

test("gvariant: escapes, byte arrays, numbers, nothing", () => {
  assert.equal(parse(`'it\\'s a \\"q\\" \\u00e9\\n'`), `it's a "q" é\n`);
  assert.equal(parse(`"say 'hi'"`), "say 'hi'");
  assert.deepEqual(parse(`[byte 0x2f, 0x64, 0x00]`), [0x2f, 0x64, 0]);
  assert.equal(bytesToString(parse(`[byte 0x2f, 0x64, 0x00]`)), "/d");
  assert.equal(parse(`b'/dev/sr0\\000'`), "/dev/sr0");
  assert.deepEqual(parse(`(int32 -5, 1.5, uint32 7, false, nothing)`), [-5, 1.5, 7, false, null]);
  assert.deepEqual(parse(`('/run/media/me/X',)`), ["/run/media/me/X"]);
  assert.deepEqual(parse("()"), []);
  assert.throws(() => parse("{'a': }"));
  assert.throws(() => parse("('unterminated"));
  assert.throws(() => parse("(1,) extra"));
});

// ---- volumes
const U = "org.freedesktop.UDisks2.";
const drive = (o) => ({ [U + "Drive"]: Object.assign({ Removable: false, MediaRemovable: false, Ejectable: false, ConnectionBus: "",
  Media: "", MediaCompatibility: [], Optical: false, Vendor: "", Model: "", CanPowerOff: false }, o) });
const block = (dev, drv, o = {}, more = {}) => Object.assign({ [U + "Block"]: Object.assign({ Device: dev, PreferredDevice: dev, Drive: drv,
  IdUsage: "filesystem", IdType: "vfat", IdLabel: "", Size: 16e9, HintIgnore: false, HintSystem: false, HintAuto: true, HintName: "",
  CryptoBackingDevice: "/", ReadOnly: false }, o) }, more);
const fs = (mounts = []) => ({ [U + "Filesystem"]: { MountPoints: mounts } });
const D = "/org/freedesktop/UDisks2/drives/", B = "/org/freedesktop/UDisks2/block_devices/";

const OBJS = {
  [D + "Internal"]: drive({ Model: "Internal HDD" }),
  [B + "sda4"]: block("/dev/sda4", D + "Internal", { HintSystem: true, HintAuto: false }, fs(["/home"])),
  [D + "Stick"]: drive({ Removable: true, MediaRemovable: true, ConnectionBus: "usb", Vendor: "Kingston", Model: "DataTraveler", CanPowerOff: true }),
  [B + "sdb1"]: block("/dev/sdb1", D + "Stick", { IdLabel: "PHOTOS" }, fs([])),
  [D + "Safe"]: drive({ ConnectionBus: "usb", Model: "Safe", CanPowerOff: true }),
  [B + "sdc1"]: block("/dev/sdc1", D + "Safe", { IdUsage: "crypto", IdType: "crypto_LUKS" }, { [U + "Encrypted"]: { CleartextDevice: B + "dm_2d0" } }),
  [B + "dm_2d0"]: block("/dev/dm-0", "/", { CryptoBackingDevice: B + "sdc1", IdLabel: "Safe", IdType: "ext4" }, fs(["/run/media/me/Safe"])),
  [D + "Locked"]: drive({ Removable: true, MediaRemovable: true, ConnectionBus: "usb", Model: "Locked" }),
  [B + "sdd1"]: block("/dev/sdd1", D + "Locked", { IdUsage: "crypto", IdType: "crypto_LUKS" }, { [U + "Encrypted"]: { CleartextDevice: "/" } }),
  [D + "Card"]: drive({ Removable: true, MediaRemovable: true, ConnectionBus: "sdio", Media: "flash_sd" }),
  [B + "mmcblk0p1"]: block("/dev/mmcblk0p1", D + "Card", { IdLabel: "CAM" }, fs([])),
  [D + "Dvd"]: drive({ Removable: true, MediaRemovable: true, Optical: true, MediaCompatibility: ["optical_cd", "optical_dvd"], Media: "optical_dvd" }),
  [B + "sr0"]: block("/dev/sr0", D + "Dvd", { IdLabel: "DISC", IdType: "iso9660" }, fs([])),
  [B + "sde1"]: block("/dev/sde1", D + "Stick", { IdLabel: "IGNORED", HintIgnore: true }, fs([])),
  [B + "loop0"]: block("/dev/loop0", "/", { IdLabel: "ISO" }, fs([])),
  [B + "sdb"]: block("/dev/sdb", D + "Stick", { IdUsage: "", IdType: "" }),        // partition table: no filesystem
};

test("volumes: external filesystems and LUKS containers only; system, ignored, loop, tables left out", () => {
  const v = volumes(OBJS);
  assert.deepEqual(v.map((x) => x.device), ["/dev/mmcblk0p1", "/dev/sdb1", "/dev/sdc1", "/dev/sdd1", "/dev/sr0"]);
  const by = Object.fromEntries(v.map((x) => [x.key, x]));
  assert.deepEqual([by.sdb1.kind, by.sdb1.label, by.sdb1.encrypted, by.sdb1.fsObject, by.sdb1.canPowerOff], ["usb", "PHOTOS", false, B + "sdb1", true]);
  assert.deepEqual([by.sdc1.kind, by.sdc1.encrypted, by.sdc1.unlocked, by.sdc1.fsObject, by.sdc1.mountpoints, by.sdc1.label],
    ["disk", true, true, B + "dm_2d0", ["/run/media/me/Safe"], "Safe"]);
  assert.deepEqual([by.sdd1.encrypted, by.sdd1.unlocked, by.sdd1.fsObject, by.sdd1.label], [true, false, "", "Locked"]);
  assert.equal(by.mmcblk0p1.kind, "sd");
  assert.equal(by.sr0.kind, "optical");
  assert.equal(volumes({}).length, 0);
  assert.equal(volumes(null).length, 0);
});

test("kindOf: usb stick, external disk, sd, optical, other", () => {
  assert.equal(kindOf({ ConnectionBus: "usb", Removable: true }), "usb");
  assert.equal(kindOf({ ConnectionBus: "usb", Removable: false }), "disk");
  assert.equal(kindOf({ ConnectionBus: "sdio" }), "sd");
  assert.equal(kindOf({ Media: "flash_sd" }), "sd");
  assert.equal(kindOf({ MediaCompatibility: ["optical_cd"] }), "optical");
  assert.equal(kindOf({ ConnectionBus: "ieee1394" }), "other");
});

test("reason: UDisks2 errors in plain words", async () => {
  const { parse } = await import("../../model/gvariant.mjs");
  assert.match(reason("Error: GDBus.Error:org.freedesktop.UDisks2.Error.DeviceBusy: Error unmounting /dev/sdb1: target is busy"), /^busy/);
  assert.match(reason("Error unlocking /dev/sdd1: Failed to activate device: Operation not permitted"), /wrong passphrase/);
  assert.match(reason("Error unlocking /dev/sdd1: Failed to activate device: Operation not permitted", "unlock"), /wrong passphrase/);
  assert.match(reason("GDBus.Error:org.freedesktop.UDisks2.Error.NotAuthorizedDismissed: Not authorized"), /not authorized/);
  assert.equal(reason("Error: GDBus.Error:org.freedesktop.UDisks2.Error.Failed: Error mounting /dev/sdb1: bad superblock"), "Error mounting /dev/sdb1: bad superblock");
  assert.equal(reason(""), "");
  assert.equal(humanSize(15931539456), "16 GB");
  assert.equal(humanSize(1.5e9), "1.5 GB");

  // GVariant edge cases: compact @as[] / (@a{sv} {}), bare @ rejection, __proto__ key safety.
  assert.deepEqual(parse("@as[]"), []);
  assert.deepEqual(parse("(@a{sv} {},)"), [{}]);
  assert.throws(() => parse("@ {}"), /bad type annotation/);
  const protoDict = parse("{'__proto__': {'x': 1}}");
  assert.equal(Object.prototype.x, undefined);
  assert.deepEqual(Object.getOwnPropertyDescriptor(protoDict, "__proto__").value, { x: 1 });
});

// ---- contract
const input = (o = {}) => Object.assign({ status: "ready", volumes: volumes(OBJS), busy: "", busyAction: "", lastError: null, unlock: null,
  monitor: "ok", monitorError: "", automount: false, opener: "ok" }, o);
const acts = (c, key) => c.actions.filter((a) => a.arg?.key === key && !a.hidden).map((a) => a.id);

test("storage: per volume actions by state; LUKS locked vs unlocked; safely remove on each", () => {
  const c = storage.derive(input());
  assert.equal(c.state, "ok");
  assert.equal(c.label, "5");
  assert.deepEqual(acts(c, "sdb1"), ["mount", "remove"]);
  assert.deepEqual(acts(c, "sdc1"), ["open", "unmount", "lock", "remove"]);
  assert.deepEqual(acts(c, "sdd1"), ["unlock", "remove"]);
  const sec = c.detail.sections.find((s) => s.key === "sdc1");
  assert.match(sec.title, /\(LUKS\)/);
  assert.match(sec.body, /unlocked, mounted at \/run\/media\/me\/Safe/);
  assert.match(c.detail.sections.find((s) => s.key === "sdd1").body, /^locked/);
  assert.ok(c.actions.filter((a) => !a.hidden).every((a) => a.section));
});

test("storage: busy disables actions with the reason; errors show on their volume; monitor down → notice", () => {
  const b = storage.derive(input({ busy: "sdb1", busyAction: "unmount" }));
  assert.ok(b.actions.filter((a) => a.id !== "open").every((a) => !a.enabled && /busy: unmount sdb1/.test(a.reason)));
  const e = storage.derive(input({ lastError: { key: "sdb1", action: "unmount", reason: "busy: a program still has files open on it" } }));
  assert.equal(e.level, "notice");
  assert.match(e.detail.sections.find((s) => s.key === "sdb1").body, /unmount: busy: a program still has files open/);
  const m = storage.derive(input({ monitor: "restarting", monitorError: "gdbus monitor exited (1); restarting in 2 s" }));
  assert.equal(m.level, "notice");
  assert.equal(m.detail.monitor, "restarting");
  assert.equal(storage.derive(input({ volumes: [] })).state, "empty");
  const off = storage.derive({ status: "off" });
  assert.deepEqual([off.state, off.level, off.label, off.actions.length, off.detail.monitor], ["off", "normal", "off", 0, "off"]);
  assert.equal(storage.derive({ status: "unavailable", error: "gdbus is not installed (glib2)" }).state, "unavailable");
  assert.equal(storage.derive({ status: "error", error: "UDisks2 is not running (udisks2.service)" }).state, "error");
  assert.equal(storage.derive(null).state, "loading");
});

test("storage: unlock prompt; the passphrase is free text, checked, never echoed", () => {
  const c = storage.derive(input({ unlock: { key: "sdd1", state: "prompt", error: "" } }));
  assert.equal(c.detail.unlock.key, "sdd1");
  assert.equal(storage.validate(c, "unlockSubmit", { key: "sdd1", passphrase: "hunter2" }), "");
  for (const bad of [{ key: "sdd1", passphrase: "" }, { key: "sdb1", passphrase: "hunter2" }, { key: "sdd1" }]) {
    const why = storage.validate(c, "unlockSubmit", bad);
    assert.ok(why !== "" && !why.includes("hunter2"), why);
  }
  assert.equal(storage.validate(c, "unlockCancel", { key: "sdd1" }), "");
  const checking = storage.derive(input({ unlock: { key: "sdd1", state: "checking", error: "" } }));
  assert.match(storage.validate(checking, "unlockSubmit", { key: "sdd1", passphrase: "x" }), /disabled/);
  assert.match(storage.validate(storage.derive(input()), "unlockSubmit", { key: "sdd1", passphrase: "x" }), /no unlock prompt/);
  // a prompt for a volume that is gone isn't shown
  assert.equal(storage.derive(input({ unlock: { key: "gone", state: "prompt", error: "" } })).detail.unlock, null);
});

test("gvariant: UTF-8 byte strings, inf/nan, and bad \\x escape", () => {
  assert.equal(parse("b'/run/media/u/Photos \\xe2\\x80\\x94 2026\\x00'"), "/run/media/u/Photos — 2026");
  assert.equal(bytesToString([0x2f, 0x6d, 0x2f, 0xe6, 0x97, 0xa5, 0xe6, 0x9c, 0xac, 0x00]), "/m/日本");
  assert.deepEqual(parse("(inf, -inf)"), [Infinity, -Infinity]);
  assert.ok(Number.isNaN(parse("nan")));
  assert.throws(() => parse("'\\xZZ'"), /bad hex escape/);
});

test("gvariant: non-ASCII UTF-8 bytestrings preserve characters", () => {
  assert.equal(parse("b'/run/media/user/日本語\\x00'"), "/run/media/user/日本語");
  assert.equal(parse("b'/run/media/user/Café\\x00'"), "/run/media/user/Café");
  assert.equal(parse("b'/run/media/user/Caf\\xc3\\xa9\\x00'"), "/run/media/user/Café");
  assert.equal(parse("b'/mnt/💾\\x00'"), "/mnt/💾");
});
