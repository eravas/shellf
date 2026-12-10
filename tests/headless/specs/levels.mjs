// Volume, microphone, brightness: through the program stubs, by IPC, hardware-key calls and pointer.
import { writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { ok, same, eventually, sleep, pointer } from "../lib/spec.mjs";
import { panel, module_ } from "../lib/shell.mjs";

const TILES = ["clock", "decor", { type: "system", items: ["volume", "microphone", "brightness"] }, "power"];
const gauge = (d, n) => module_(d, n).gauge === true;
const SET = { volume: /^wpctl set-volume @DEFAULT_AUDIO_SINK@ (.*)$/gm, microphone: /^wpctl set-volume @DEFAULT_AUDIO_SOURCE@ (.*)$/gm, brightness: /^brightnessctl .* set (.*)$/gm };
const written = (s, c) => [...s.calls().matchAll(SET[c])].map((m) => m[1]);

export default async function (t) {
  await t.shell("levels", { config: { bar: { tiles: TILES }, dryRun: false }, expect: [/shellf: \w+ \w+: /, /shellf launch: .*test refusal/] }, async (s) => {
    const at = (c, p) => s.want(`${c} is at ${p} %`, (d) => d[c].detail.percent === p);

    await t.test("without PipeWire, volume and microphone come from wpctl, apart from each other", () => {
      const d = s.dump();
      same([d.volume.detail.backend, d.volume.detail.percent, d.volume.detail.sink], ["wpctl", 40, "Stub Sink"], "volume");
      same([d.microphone.detail.percent, d.microphone.detail.sink], [70, "Stub Mic"], "microphone");
      same([d.brightness.state, d.brightness.detail.device], ["ok", "stub_backlight"], "brightness");
    });
    await t.test("set and step write the new level once, to the right device", async () => {
      for (const [c, action, arg, want, text] of [["volume", "set", { percent: 33 }, 33, "0.33"], ["volume", "step", { delta: 5 }, 38, "0.38"],
        ["microphone", "set", { percent: 10 }, 10, "0.10"], ["brightness", "set", { percent: 20 }, 20, "20%"], ["brightness", "step", { delta: 5 }, 25, "25%"]]) {
        const n = written(s, c).length;
        ok(s.act(c, action, arg) === "ok", `${c} ${action} is accepted`);
        await at(c, want);
        await sleep(200);
        same(written(s, c).slice(n), [text], `${c} ${action}: writes`);
      }
    });
    await t.test("refuses steps and levels it doesn't offer", () => {
      for (const [c, action, arg] of [["volume", "step", { delta: 7 }], ["volume", "set", { percent: 33.5 }], ["volume", "set", { percent: 101 }], ["volume", "set", { percent: "50" }],
        ["volume", "set", {}], ["volume", "set", { percent: 5, x: 1 }], ["brightness", "set", { percent: 0 }]]) {
        ok(s.act(c, action, arg) === "refused", `${c} ${action} ${JSON.stringify(arg)} is refused`);
      }
    });
    await t.test("brightness steps down to 1 %, never to a black screen", async () => {
      s.act("brightness", "set", { percent: 8 });
      await at("brightness", 8);
      for (let i = 0; i < 4; i++) { const was = s.dump().brightness.detail.percent; s.act("brightness", "step", { delta: -5 }); if (was > 1) await s.want("it steps", (d) => d.brightness.detail.percent < was); }
      ok(s.dump().brightness.detail.percent === 1 && !written(s, "brightness").includes("0%"), "stops at 1 %", written(s, "brightness"));
    });
    await t.test("mute is per device", async () => {
      s.act("microphone", "toggleMute");
      const d = await s.want("the microphone is muted", (x) => x.microphone.state === "muted");
      ok(d.volume.state === "ok", "the volume isn't");
      s.act("microphone", "toggleMute");
      await s.want("and back", (x) => x.microphone.state === "ok");
    });
    await t.test("hardware keys: by role or id, with the configured step", async () => {
      s.act("volume", "set", { percent: 40 });
      await at("volume", 40);
      ok(s.ipc("key", "volume", "up") === "ok", "up");
      await at("volume", 45);
      ok(s.ipc("key", "volume", "toggleMute") === "ok", "mute");
      await s.want("muted", (d) => d.volume.state === "muted");
      s.ipc("key", "volume", "toggleMute");
      await s.want("unmuted", (d) => d.volume.state === "ok");
    });

    await t.test("wheel on the bar steps the level, opens no panel", async () => {
      for (const c of ["volume", "brightness"]) {
        s.act(c, "set", { percent: 40 });
        await at(c, 40);
        await s.wheel(c, 1);
        const d = await at(c, 45);
        ok(panel(d).phase === undefined, "no panel");
        await s.reset();
      }
    });
    await t.test("click mutes and unmutes; right click opens the mixer, in its own scope", async () => {
      await s.click("volume");
      await s.want("muted", (d) => d.volume.state === "muted");
      await s.click("volume");
      await s.want("unmuted", (d) => d.volume.state === "ok");
      await s.click("volume", "right");
      await eventually("pavucontrol-qt starts", () => /^pavucontrol-qt/m.test(s.calls()));
      ok(/^systemd-run --user --scope --slice=app\.slice --unit=app-shellf-pavucontrol-qt-[0-9a-f]+ /m.test(s.calls()), "through systemd-run, under app.slice", s.calls().match(/^systemd-run.*$/gm));
    });
    await t.test("the pointer over a level opens its gauge; leaving folds it", async () => {
      await s.hover("volume");
      await s.want("the gauge opens", (d) => gauge(d, "volume"));
      await pointer.move(s.away());
      await s.want("the gauge folds", (d) => !gauge(d, "volume"));
    });
    await t.test("a key opens its gauge, repeats hold it, another level's takes over, it folds by itself", async () => {
      s.ipc("key", "volume", "up");
      await s.want("volume's gauge opens", (d) => gauge(d, "volume"), 1500);
      for (let i = 0; i < 4; i++) { await sleep(300); s.ipc("key", "volume", i % 2 ? "up" : "down"); ok(gauge(s.dump(), "volume"), "held open by the repeats"); }
      s.ipc("key", "brightness", "up");
      await s.want("brightness's opens and volume's folds", (d) => gauge(d, "brightness") && !gauge(d, "volume"), 1500);
      await s.want("then it folds too", (d) => !gauge(d, "brightness"));
    });
    await t.test("with a panel open a key still works and opens no gauge", async () => {
      await s.open("power");
      const was = s.dump().volume.detail.percent;
      s.ipc("key", "volume", "up");
      const d = await s.want("the level changes", (x) => x.volume.detail.percent !== was);
      ok(!gauge(d, "volume") && panel(d).component === "power", "no gauge, the panel stays");
    });
    await t.test("what isn't hovered holds still while a gauge grows, and all returns after", async () => {
      const rest = await s.settled(), others = (d) => JSON.stringify(["volume", "microphone", "brightness"].map((n) => [n, module_(d, n).width, module_(d, n).height]));
      await s.hover("volume");
      await s.want("open", (d) => gauge(d, "volume"));
      await pointer.move(s.away());
      await s.want("folded", (d) => !gauge(d, "volume"));
      same(others(await s.settled()), others(rest), "sizes");
    });

    await t.test("a burst during a slow write ends on the last value, with at most two writes", async () => {
      for (const c of ["volume", "brightness"]) {
        s.act(c, "set", { percent: 5 });
        await at(c, 5);
        writeFileSync(join(s.dir, "slow-set"), "3");
        const n = written(s, c).length;
        for (let i = 1; i <= 15; i++) s.act(c, "set", { percent: 10 + i });
        rmSync(join(s.dir, "slow-set"), { force: true });
        await s.want("the last value arrives", (d) => d[c].detail.percent === 25, 12000);
        await eventually("the last value is written", () => /^(0\.25|25%)$/.test(written(s, c).at(-1)));
        ok(written(s, c).length - n <= 2, `${c}: at most two writes`, written(s, c).slice(n));
      }
    });
    await t.test("a program that can't be started says why; nothing is started another way", async () => {
      writeFileSync(join(s.dir, "systemd-run.fail"), "");
      const n = (s.calls().match(/^pavucontrol-qt/gm) ?? []).length;
      s.act("volume", "openMixer");
      const d = await s.want("the reason is in the contract", (x) => /test refusal/.test(x.volume.detail.lastError));
      ok(d.volume.level === "notice" && (s.calls().match(/^pavucontrol-qt/gm) ?? []).length === n, "a notice, no launch", d.volume.level);
      rmSync(join(s.dir, "systemd-run.fail"));
    });
    await t.test("wpctl failing is an error with its message, and retry recovers", async () => {
      writeFileSync(join(s.dir, "wpctl.fail"), "");
      s.act("volume", "step", { delta: 5 });
      await s.want("error, with a retry", (d) => d.volume.state === "error" && /failing on purpose/.test(d.volume.detail.error) && d.volume.actions.some((a) => a.id === "retry" && a.enabled));
      rmSync(join(s.dir, "wpctl.fail"));
      s.act("volume", "retry");
      await s.want("ok again", (d) => d.volume.state === "ok");
    });
  });
}
