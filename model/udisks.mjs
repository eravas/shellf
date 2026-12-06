// Pure: UDisks2's GetManagedObjects (parsed by gvariant.mjs) → the bar's storage volumes, and
// gdbus/udisksctl error text → a short reason. No Qt; node tests load the same file.
import { bytesToString } from "./gvariant.mjs";

const U = "org.freedesktop.UDisks2.";
const EXTERNAL_BUS = new Set(["usb", "sdio", "ieee1394"]);

// What kind of device, for its icon: usb (stick), sd, disk (external), optical, other.
export function kindOf(drive) {
  const compat = drive.MediaCompatibility ?? [];
  const media = drive.Media ?? "";
  if (compat.some((m) => m.startsWith("optical")) || media.startsWith("optical")) return "optical";
  if (media.startsWith("flash_sd") || media.startsWith("flash_mmc") || compat.some((m) => m.startsWith("flash_sd"))
    || drive.ConnectionBus === "sdio") return "sd";
  if (drive.ConnectionBus === "usb") return drive.Removable || drive.MediaRemovable ? "usb" : "disk";
  return "other";
}

// A drive counts as external if it can be removed, or sits on an external bus.
function external(drive) {
  return !!(drive && (drive.Removable || drive.MediaRemovable || drive.Ejectable || EXTERNAL_BUS.has(drive.ConnectionBus)));
}

const mountsOf = (fs) => (fs?.MountPoints ?? []).map(bytesToString).filter((m) => m);

// objects: { "<object path>": { "<interface>": { prop: value } } }
// → [{ key, object, device, drive, kind, label, size, encrypted, unlocked, cleartext,
//      fsObject, mountpoints, canPowerOff, auto }], sorted by device.
// Shown: blocks with a filesystem or a LUKS container on an external drive, never with
// HintIgnore or HintSystem, never a cleartext device itself (it is shown through the LUKS
// container it opens). Partition tables, swap, loop devices (no drive) are left out.
export function volumes(objects) {
  const objs = objects ?? {};
  const out = [];
  for (const [path, ifs] of Object.entries(objs)) {
    const b = ifs[U + "Block"];
    if (!b || b.HintIgnore || b.HintSystem) continue;
    if (b.CryptoBackingDevice && b.CryptoBackingDevice !== "/") continue;
    const enc = ifs[U + "Encrypted"];
    const fs = ifs[U + "Filesystem"];
    const encrypted = !!enc || b.IdUsage === "crypto";
    if (!encrypted && !fs) continue;
    const driveIfs = objs[b.Drive] ?? {};
    const drive = driveIfs[U + "Drive"];
    if (!external(drive)) continue;
    // An unlocked container: its cleartext block holds the filesystem.
    const clear = encrypted && enc && enc.CleartextDevice && enc.CleartextDevice !== "/" ? enc.CleartextDevice : "";
    const clearIfs = clear ? objs[clear] ?? {} : {};
    const fsIfs = encrypted ? clearIfs[U + "Filesystem"] : fs;
    const clearBlock = clearIfs[U + "Block"];
    const label = b.HintName || b.IdLabel || (clearBlock && (clearBlock.HintName || clearBlock.IdLabel))
      || [drive.Vendor, drive.Model].filter((s) => s).join(" ").trim() || bytesToString(b.Device).split("/").pop();
    out.push({
      key: path.split("/").pop(), object: path, device: bytesToString(b.PreferredDevice) || bytesToString(b.Device),
      drive: b.Drive, kind: kindOf(drive), label, size: b.Size ?? 0,
      encrypted, unlocked: encrypted ? clear !== "" : null, cleartext: clear,
      fsObject: encrypted ? (fsIfs ? clear : "") : path,
      fsType: (encrypted ? clearBlock?.IdType : b.IdType) ?? "",
      mountpoints: mountsOf(fsIfs), canPowerOff: !!drive.CanPowerOff, auto: !!b.HintAuto, readOnly: !!b.ReadOnly,
    });
  }
  return out.sort((a, b) => a.device.localeCompare(b.device));
}

// "1.9 GB" style sizes (decimal, as file managers and disk labels show them).
export function humanSize(bytes) {
  const n = Number(bytes) || 0;
  if (n <= 0) return "";
  const u = ["B", "kB", "MB", "GB", "TB"];
  let i = 0, v = n;
  while (v >= 1000 && i < u.length - 1) { v /= 1000; i++; }
  return `${v >= 10 || i === 0 ? Math.round(v) : v.toFixed(1)} ${u[i]}`;
}

// gdbus / udisksctl stderr → a short reason the popover can show. Known UDisks2 errors get
// plain words; anything else keeps the service's own message.
const REASONS = [
  [/DeviceBusy|target is busy/i, "busy: a program still has files open on it"],
  [/NotAuthorized(Dismissed|CanObtain)?|not authorized/i, "not authorized (the authentication was refused or cancelled)"],
  [/NotMounted|not mounted/i, "not mounted"],
  [/AlreadyMounted|already mounted/i, "already mounted"],
  [/Cancelled/i, "cancelled"],
  [/Timed out|Timeout was reached|did not receive a reply/i, "UDisks2 did not answer in time"],
  [/Failed to activate device|No key available|incorrect passphrase/i, "wrong passphrase"],
];
export function reason(err, action = "") {
  const e = String(err ?? "").trim();
  if (!e) return "";
  if (action === "unlock" && /Operation not permitted/i.test(e)) return "wrong passphrase";
  for (const [re, words] of REASONS) if (re.test(e)) return words;
  // "Error: GDBus.Error:org.freedesktop.UDisks2.Error.Failed: Error mounting …: <detail>"
  const m = /GDBus\.Error:[\w.]+:\s*([\s\S]*)$/.exec(e);   // no /s flag: QML's JS engine rejects it
  return (m ? m[1] : e).split("\n")[0].slice(0, 200);
}
