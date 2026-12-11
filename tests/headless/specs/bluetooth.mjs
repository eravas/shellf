// Bluetooth on a fake BlueZ (always a dry run): the devices, the keyboard, an adapter that goes.
import { ok, same, key, world, eventually } from "../lib/spec.mjs";
import { panel, module_ } from "../lib/shell.mjs";

export default async function (t) {
  await t.shell("bluetooth", { config: { bar: { tiles: ["clock", "decor", "bluetooth", "network"] } } }, async (s) => {
    const devices = () => s.dump().bluetooth.detail.devices;
    await t.test("lists the paired devices and which are connected", () => {
      same([s.dump().bluetooth.state, devices().length, devices().filter((x) => x.connected).length], ["connected", 5, 2], "state, devices, connected");
    });
    await t.test("by keyboard: nothing happens before a device is chosen; Enter acts on the chosen one", async () => {
      await s.open("bluetooth");
      await key("Return");
      await s.never("an action", (d) => d.bluetooth.detail.last !== null, 400);
      const phone = devices().find((x) => x.name === "Pixel 9");
      await s.toItem(phone.address);
      await key("Return");
      const d = await s.want("connect, recorded", (x) => x.bluetooth.detail.last?.action === "connect");
      ok(d.bluetooth.detail.last.address === phone.address && d.bluetooth.detail.last.dryRun === true, "that device, dry", d.bluetooth.detail.last);
    });
    await t.test("the keyboard reaches every device, then the buttons", async () => {
      await s.open("bluetooth");
      const seen = new Set();
      for (let i = 0; i < 30 && !panel(s.dump()).focus; i++) { const at = panel(s.dump()).bodySelected; if (at) seen.add(at); await key("Tab"); }
      same([...seen].sort(), devices().map((x) => x.address).sort(), "devices visited");
      await s.toButton("togglePower");
    });
    await t.test("power is a dry run; pairing hands off to blueman", async () => {
      ok(s.act("bluetooth", "togglePower") === "ok", "accepted");
      const d = await s.want("recorded", (x) => x.bluetooth.detail.last?.action === "togglePower");
      ok(d.bluetooth.detail.enabled === true, "still powered");
      s.act("bluetooth", "pair");
      await eventually("blueman-manager starts", () => /^blueman-manager/m.test(s.calls()));
    });
    await t.test("off, or with nothing paired, the plate is still there and its disc does what is left to do", async () => {
      world.fakes.bluez.tell("power off");
      await s.want("off", (x) => x.bluetooth.state === "off");
      await s.open("bluetooth");
      await s.click("volvelle:disc");
      const d = await s.want("power, recorded", (x) => x.bluetooth.detail.last?.action === "togglePower");
      ok(d.bluetooth.detail.last.dryRun === true, "dry", d.bluetooth.detail.last);
      world.fakes.bluez.tell("power on");
      await s.want("on again", (x) => x.bluetooth.detail.enabled === true);
      world.fakes.bluez.tell("unpair");
      await s.want("on, nothing paired", (x) => x.bluetooth.state === "on" && x.bluetooth.detail.devices.length === 0);
      const before = s.calls().split("blueman-manager").length;
      await s.click("volvelle:disc");
      await eventually("pairing starts", () => s.calls().split("blueman-manager").length > before);
      await s.closed();
    });
    await t.test("an adapter that vanishes stays on the bar as a failure that says why; the network is unaffected", async () => {
      world.fakes.bluez.tell("unplug");
      await s.want("gone", (x) => x.bluetooth.state === "gone", 8000);
      const d = await s.settled();
      ok(d.bluetooth.level === "critical" && d.bluetooth.detail.error !== "", "critical, with a reason", d.bluetooth);
      ok(!module_(d, "bluetooth").hidden && !module_(d, "network").hidden, "both are on the bar");
    });
  });
}
