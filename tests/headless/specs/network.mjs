// Wi-Fi against a fake NetworkManager on the private bus: the one place the real connect path runs.
import { ok, same, key, type, world, eventually, sleep, pointer, startFake, newBus } from "../lib/spec.mjs";
import { panel } from "../lib/shell.mjs";

const join_ = (d) => d.network.detail.join;
const listed = (d) => d.network.detail.networks.map((n) => n.name);
const WRONG = "wrong-pass-xyz", RIGHT = "correct horse";

export default async function (t) {
  const sent = (what, ssid) => world.fakes.nm.events().filter((e) => e.ev === what && (!ssid || e.ssid === ssid)).length;
  const bar = { tiles: ["clock", "decor", "network"] };

  await t.shell("network", { config: { bar }, joinsNetworks: true, secrets: [WRONG, RIGHT] }, async (s) => {
    const scanned = () => s.want("the scan lists the networks", (d) => listed(d).length === 6);
    const ask = async (name) => {
      await s.open("network");
      await scanned();
      await s.toItem(name);
      await key("Return");
      await s.want(`${name} asks for its password, and the panel makes way`, (d) => join_(d)?.state === "prompt" && d.windows.networkJoin.open && panel(d).phase === undefined);
      await sleep(300);
    };
    const answer = async (text) => { await type(text); await key("Return"); };

    await t.test("shows the connected network, and for each other one what can be done", async () => {
      await s.want("connected to Home", (d) => d.network.label === "Home");
      await s.open("network");
      const d = await scanned();
      same(Object.fromEntries(d.network.actions.filter((a) => a.arg?.name).map((a) => [a.arg.name, a.id]).sort()),
        { Cafe: "join", Corp: "setup", Home: "disconnect", Neighbour: "join", "New-WPA3": "join", Stale: "connect" }, "actions");
    });
    await t.test("the keyboard visits every network once, then the buttons, and comes round", async () => {
      await s.open("network");
      const all = listed(await scanned()), seen = [];
      for (let i = 0; i < 30 && !panel(s.dump()).focus; i++) { const at = panel(s.dump()).bodySelected; if (at) seen.push(at); await key("Tab"); await sleep(60); }
      same(seen.slice().sort(), all.slice().sort(), "networks visited");
      await s.toButton("nmtui");
      await s.toItem(all[0]);
    });
    await t.test("the selected network's name is shown, the hovered one's instead while the pointer is there", async () => {
      await s.open("network");
      const [a, b] = listed(await scanned());
      const shown = (d) => panel(d).bodyLabels.filter((l) => l.shown).map((l) => l.name).join();
      await s.toItem(a);
      await s.want(`${a}'s`, (d) => shown(d) === a);
      const l = panel(await s.settled().catch(() => s.dump())).bodyLabels.find((x) => x.name === b);
      await pointer.move({ x: l.x + l.width / 2, y: l.y + l.height / 2 });
      await s.want(`${b}'s under the pointer`, (d) => shown(d) === b);
      await pointer.move(s.away());
      await s.want(`${a}'s again`, (d) => shown(d) === a);
    });
    await t.test("Esc in the dialog: nothing reaches NetworkManager", async () => {
      const n = sent("add");
      await ask("Neighbour");
      ok(listed(s.dump()).includes("Neighbour"), "still listed while the dialog is open");
      await key("Escape");
      await s.want("cancelled", (d) => !join_(d));
      ok(sent("add") === n, "nothing was sent");
    });
    await t.test("a password that is too short is refused here; a wrong one asks again; cancelling forgets the try", async () => {
      const n = sent("add");
      await ask("Neighbour");
      await answer("short");
      const d = await s.want("refused", (x) => join_(x)?.state === "retry");
      ok(/at least 8/.test(join_(d).error) && sent("add") === n, "with the reason, and nothing sent", join_(d));
      await answer(WRONG);
      await s.want("wrong password", (x) => join_(x)?.state === "retry" && join_(x).error === "wrong password", 8000);
      await key("Escape");
      await eventually("the profile with the wrong password is deleted", () => sent("delete", "Neighbour") > 0);
      await s.want("closed", (x) => !join_(x));
    });
    await t.test("the right password connects and closes the dialog", async () => {
      await ask("Neighbour");
      await answer(RIGHT);
      await s.want("connected", (d) => d.network.label === "Neighbour" && !join_(d), 8000);
    });
    await t.test("a saved password that stopped working is asked for and saved over, the profile kept", async () => {
      const n = sent("delete");
      ok(s.act("network", "connect", { name: "Stale" }) === "ok", "accepted");
      await s.want("asks", (d) => join_(d)?.name === "Stale" && join_(d).state === "retry", 8000);
      await sleep(300);
      await answer(RIGHT);
      await s.want("connected", (d) => d.network.label === "Stale" && !join_(d), 8000);
      ok(world.fakes.nm.events().some((e) => e.ev === "update" && e.ssid === "Stale" && e.right) && sent("delete") === n, "updated, not deleted");
    });
    await t.test("an open network joins at once, from the Codex too", async () => {
      s.ipc("codex", "aether");
      await s.want("the Codex scans", (d) => d.codex.open && panel(d).phase === "open" && listed(d).includes("Cafe"));
      await s.walk("Cafe", (d) => d.codex.star, (x) => x === "Cafe");
      await key("Return");
      const d = await s.want("connected", (x) => x.network.label === "Cafe", 8000);
      ok(!join_(d), "no dialog");
    });
  });

  // Where actions aren't for real (every other instance): recorded, not done.
  const bus = newBus();
  await startFake("nm", bus);
  await t.shell("network-dry", { config: { bar, apps: { terminal: ["kitty"] } }, env: { DBUS_SYSTEM_BUS_ADDRESS: bus.addr }, expect: [/UPower|[Bb]lue[Zz]|upower|PowerProfiles|shellf/] }, async (s) => {
    await t.test("a dry run records Wi-Fi off and changes nothing; nmtui opens in the terminal", async () => {
      ok(s.act("network", "toggleWifi") === "ok", "accepted");
      const d = await s.want("recorded", (x) => x.network.detail.last?.action === "toggleWifi");
      ok(d.network.detail.last.dryRun === true && d.network.detail.wifiEnabled === true, "Wi-Fi is still on", d.network.detail.last);
      s.act("network", "nmtui");
      await eventually("nmtui in kitty", () => /^kitty nmtui$/m.test(s.calls()));
    });
  });
}
