// Removable drives on a fake UDisks2: what is listed, mount and unmount, LUKS, pulled plugs.
import { ok, same, key, type, sleep, eventually, world, processesWith, newBus } from "../lib/spec.mjs";
import { bar } from "../lib/shell.mjs";

const WRONG = "wrong-pass-xyz", RIGHT = "correct horse";
const vol = (d, k) => d.storage.detail.volumes.find((v) => v.key === k);
const keys = (d) => d.storage.detail.volumes.map((v) => v.key).sort();
const mounted = (d, k) => (vol(d, k)?.mountpoints.length ?? 0) > 0;

export default async function (t) {
  const udisks = world.fakes.udisks, plug = (...a) => udisks.tell(`add ${a.join(" ")}`), pull = (n) => udisks.tell(`remove ${n}`);
  plug("sda", "internal", "HOME"); plug("sdb", "stick", "PHOTOS"); plug("sdc", "ignored", "HIDDEN"); plug("sdd", "luks");
  const tiles = ["clock", "decor", "battery", "storage"];
  const expect = [/shellf storage: (unmount .*busy|unlock .*wrong passphrase)/, /shellf monitor: gdbus monitor exited/];

  await t.shell("storage", { config: { bar: { tiles } }, secrets: [WRONG, RIGHT], expect }, async (s) => {
    const act = (action, k) => ok(s.act("storage", action, { key: k }) === "ok", `${action} ${k} is accepted`);
    const asked = async (st) => { await s.want(`the passphrase dialog: ${st}`, (d) => d.storage.detail.unlock?.state === st && d.windows.storageUnlock.open, 8000); await sleep(400); };

    await t.test("lists removable volumes only, with their kind and lock", async () => {
      const d = await s.want("two volumes, followed live", (x) => keys(x).join() === "sdb1,sdd1" && x.storage.detail.monitor === "ok");
      same([vol(d, "sdb1").kind, vol(d, "sdd1").encrypted, vol(d, "sdd1").unlocked], ["usb", true, false], "kind, encrypted, unlocked");
    });
    await t.test("a card appears when plugged in and goes when pulled", async () => {
      plug("sde", "card", "CAM");
      ok(vol(await s.want("there", (d) => vol(d, "sde1")), "sde1").kind === "sd", "a card");
      pull("sde");
      await s.want("gone", (d) => !vol(d, "sde1"));
    });
    await t.test("mount, open in the file manager, unmount", async () => {
      act("mount", "sdb1");
      await s.want("mounted", (d) => mounted(d, "sdb1") && d.storage.detail.busy === "");
      act("open", "sdb1");
      await eventually("xdg-open on the mountpoint, in its own scope", () => /^xdg-open \/run\/media\/test\/PHOTOS$/m.test(s.calls()) && /^systemd-run .*--unit=app-shellf-xdg-open-/m.test(s.calls()));
      udisks.tell("busy sdb on");
      act("unmount", "sdb1");
      const d = await s.want("a busy drive says so", (x) => /busy: a program still has files open/.test(x.storage.detail.lastError));
      ok(mounted(d, "sdb1") && d.storage.level === "notice", "still mounted, a notice");
      udisks.tell("busy sdb off");
      act("unmount", "sdb1");
      await s.want("unmounted, the error gone", (x) => !mounted(x, "sdb1") && x.storage.detail.lastError === "");
    });
    await t.test("the passphrase dialog has the keyboard to itself: panels and the cheat sheet close and stay shut", async () => {
      await s.open("battery");
      act("unlock", "sdd1");
      await asked("prompt");
      ok(bar(s.dump()).open === "" && s.ipc("cheatsheet") === "refused" && s.ipc("popover", "battery", "") === "refused", "nothing else is open");
      await key("Escape");
      const d = await s.want("Esc cancels", (x) => !x.storage.detail.unlock);
      ok(vol(d, "sdd1").unlocked === false, "still locked");
      s.ipc("cheatsheet");
      act("unlock", "sdd1");
      await asked("prompt");
      ok(!s.dump().cheatsheet.open, "the cheat sheet made way");
      s.act("storage", "unlockCancel", { key: "sdd1" });
      await s.want("cancelled", (x) => !x.storage.detail.unlock);
    });
    await t.test("unlock: a wrong passphrase asks again, the right one unlocks and mounts; it travels on stdin", async () => {
      act("unlock", "sdd1");
      await asked("prompt");
      await type(WRONG); await key("Return");
      await asked("retry");
      ok(/wrong passphrase/.test(s.dump().storage.detail.unlock.error), "says so");
      await type(RIGHT); await key("Return");
      await s.want("unlocked and mounted", (d) => vol(d, "sdd1")?.unlocked && mounted(d, "sdd1") && !d.storage.detail.unlock, 8000);
      same(udisks.events().filter((e) => e.method === "Encrypted.Unlock").map((e) => `${e.right}/${e.via}`), ["false/keyfile", "true/keyfile"], "what udisks saw");
      act("lock", "sdd1");
      await s.want("locked again", (d) => vol(d, "sdd1")?.unlocked === false);
    });
    await t.test("the watcher dying is reported, and it comes back", async () => {
      const watcher = processesWith("SHELLF_INSTANCE", `${process.pid}-storage`).filter((p) => /gdbus monitor/.test(p.cmd));
      ok(watcher.length === 1, "one gdbus process", watcher);
      process.kill(watcher[0].pid, "SIGKILL");
      await s.want("restarting, with the reason", (d) => d.storage.detail.monitor === "restarting" && /gdbus monitor exited/.test(d.storage.detail.monitorError) && d.storage.level === "notice");
      await s.want("ok again", (d) => d.storage.detail.monitor === "ok");
      plug("sdf", "stick", "LATE");
      await s.want("and it sees changes", (d) => vol(d, "sdf1"));
    });
    await t.test("safely remove: unmount, then power off", async () => {
      act("mount", "sdb1");
      await s.want("mounted", (d) => mounted(d, "sdb1") && d.storage.detail.busy === "");
      act("remove", "sdb1");
      await s.want("gone", (d) => !vol(d, "sdb1"));
      same(udisks.events().filter((e) => e.path?.includes("sdb")).map((e) => e.method).slice(-2), ["Filesystem.Unmount", "Drive.PowerOff"], "in that order");
    });
  });

  await t.shell("automount", { config: { storage: { automount: true } } }, async (s) => {
    await t.test("automount: a new plain stick only; not what was there at start, and no LUKS volume", async () => {
      await s.want("the old one is listed and watched", (d) => vol(d, "sdf1") && d.storage.detail.monitor === "ok");
      plug("sdh", "luks"); plug("sdg", "stick", "AUTO");
      await s.want("the new stick is mounted", (d) => mounted(d, "sdg1") && vol(d, "sdh1"));
      await s.never("the others are touched", (d) => mounted(d, "sdf1") || vol(d, "sdh1").unlocked || d.storage.detail.unlock);
    });
  });
  const empty = newBus();
  await t.shell("no-udisks", { env: { SHELLF_STORAGE_BUS: empty.addr } }, async (s) => {
    await t.test("UDisks2 not running is an error that says so", () => ok(s.dump().storage.state === "error" && /UDisks2 is not running/.test(s.dump().storage.detail.error), "error", s.dump().storage.detail.error));
  });
}
