// Session power and the power profile. Always a dry run; the harness also checks that no real
// power command was reached, whatever happens here.
import { ok, same, key, world } from "../lib/spec.mjs";
import { panel } from "../lib/shell.mjs";

const last = (d) => d.power.detail.last;
const idle = (d) => d.power.state === "idle";

export default async function (t) {
  await t.shell("power", { config: { bar: { tiles: ["decor", "battery", "power"] }, power: { confirmMs: 1500 }, dryRun: false }, expect: [/shellf: \w+ \w+: /] }, async (s) => {
    await t.test("tests run dry, even when the config says otherwise", () => ok(s.dump().dryRun === true, "dryRun"));
    await t.test("lock runs at once", async () => {
      ok(s.act("power", "lock") === "ok", "accepted");
      await s.want("recorded", (d) => last(d)?.action === "lock" && last(d).dryRun === true);
    });
    await t.test("reboot, power off and log out ask first, cancel offered first; confirm runs them", async () => {
      for (const what of ["reboot", "poweroff", "logout"]) {
        s.act("power", what);
        const d = await s.want(`${what} asks`, (x) => x.power.state === "confirm" && x.power.detail.pending === what);
        ok(d.power.actions[0].id === "cancel" && last(d).action !== what, "cancel first, nothing ran yet", d.power.actions.map((a) => a.id));
        s.act("power", "confirm");
        await s.want(`${what} runs (dry)`, (x) => idle(x) && last(x).action === what && last(x).dryRun === true);
      }
    });
    await t.test("cancel, no answer, and a stray confirm all run nothing", async () => {
      s.act("power", "lock");
      await s.want("lock last", (d) => last(d).action === "lock");
      s.act("power", "poweroff");
      s.act("power", "cancel");
      await s.want("cancelled", idle);
      ok(s.act("power", "confirm") === "refused", "nothing to confirm");
      s.act("power", "reboot");
      await s.want("asking", (d) => d.power.state === "confirm");
      const d = await s.want("the question expires", idle, 5000);
      ok(last(d).action === "lock", "nothing ran", last(d));
    });
  });
  await t.shell("power-keys", { config: { bar: { tiles: ["power", "decor", "battery"] }, power: { confirmMs: 60000 } } }, async (s) => {
    await t.test("by keyboard: Return on the question is the safe answer; confirming takes a deliberate step", async () => {
      ok(s.ipc("powerMenu") === "open", "the power key opens the menu");
      await s.opened("power");
      await s.toButton("poweroff");
      await key("Return");
      await s.want("asking, on cancel", (d) => d.power.state === "confirm" && panel(d).focus === "cancel");
      await key("Return");
      const d = await s.want("cancelled", idle);
      ok(last(d) === null, "nothing ran", last(d));
      await s.toButton("poweroff");
      await key("Return");
      await s.want("asking", (x) => x.power.state === "confirm");
      await s.toButton("confirm");
      await key("Return");
      await s.want("ran (dry), and closed", (x) => last(x)?.action === "poweroff" && last(x).dryRun === true && panel(x).phase === undefined);
      s.ipc("powerMenu");
      await s.opened("power");
      ok(s.ipc("powerMenu") === "closed", "the power key closes it too");
    });
    await t.test("battery: level and profile from the services; the profile change is a dry run", async () => {
      const d = s.dump();
      same([d.battery.detail.percent, d.battery.detail.profileState, d.battery.detail.profile], [63, "ready", "balanced"], "battery");
      const a = d.battery.actions.find((x) => x.id === "setProfile" && x.enabled);
      ok(a && s.act("battery", "setProfile", a.arg) === "ok", "a profile can be chosen", d.battery.actions);
      await s.never("the profile changes", (x) => x.battery.detail.profile !== "balanced");
      ok(/dry run, not setting power profile/.test(s.log), "logged instead");
    });
    await t.test("battery: warns as it empties", async () => {
      for (const [percent, level] of [[15, "warning"], [5, "critical"], [63, "normal"]]) {
        world.fakes.upower.tell(`charge ${percent}`);
        await s.want(`${percent} % is ${level}`, (d) => d.battery.detail.percent === percent && d.battery.level === level);
      }
    });
    await t.test("battery: knows when it is charging", async () => {
      for (const [state, want] of [[1, "charging"], [2, "discharging"]]) {
        world.fakes.upower.tell(`state ${state}`);
        await s.want(want, (d) => d.battery.state === want);
      }
    });
  });
}
