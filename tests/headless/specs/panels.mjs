// How any panel behaves: what the pointer reaches, the keyboard, focus, motion, dialogs on top.
import { spawnSync } from "node:child_process";
import { cpSync, rmSync } from "node:fs";
import { join } from "node:path";
import { REPO, OUT, QS, ok, same, key, sleep, eventually, appWindow, pointer, usable, picture, child } from "../lib/spec.mjs";
import { bar, panel } from "../lib/shell.mjs";

const TILES = ["clock", "decor", "battery", "network", "power"];

export default async function (t) {
  await t.shell("panels", { config: { bar: { tiles: TILES }, power: { confirmMs: 60000 } } }, async (s) => {
    const w = await appWindow("under", { width: 1280, height: 720 });
    const free = () => s.away();
    const passes = async (p, what) => { const n = w.presses(); await pointer.click(p); await eventually(`${what}: the window gets the click`, () => w.presses() === n + 1, 2500); };

    await t.test("clicks beside the bar reach the window there, expanded and compact", async () => {
      await passes(free(), "expanded");
      s.ipc("bar", "compact");
      await s.settled();
      await passes(free(), "compact");
      s.ipc("bar", "expand");
    });
    await t.test("a click on a module opens its panel; one beside it closes it and goes no further; the next passes", async () => {
      await s.click("battery");
      const d = await s.opened("battery"), n = w.presses(), p = s.away(d);
      await pointer.click(p);
      await s.closed();
      await sleep(300);
      ok(w.presses() === n, "the window under it got nothing");
      await s.settled();
      await passes(p, "after closing");
    });
    await t.test("a panel moves no window and covers only itself", async () => {
      const at = () => JSON.stringify([usable(), w.rect()]);
      const before = at(), p = free(), was = picture().at(p);
      const d = await s.open("network");
      ok(at() === before, "the window and its space are unchanged", at());
      const q = s.away(d);
      ok(picture().at(q) === was, "beside the panel the window still shows");
    });
    await t.test("opening another panel replaces the one that is open", async () => {
      await s.open("clock");
      await s.open("power");
      ok(bar(s.dump()).open === "power", "only power is open");
    });
    await t.test("the keyboard opens a module from the bar, Esc goes back", async () => {
      await s.toModule("battery");
      await key("Return");
      await s.opened("battery");
      await key("Escape");
      await s.closed();
    });
    await t.test("closing a panel cancels the question it asked", async () => {
      await s.open("power");
      s.act("power", "reboot");
      await s.want("asking, focus on the safe answer", (d) => d.power.state === "confirm" && panel(d).focus === "cancel");
      await key("Escape");
      await s.closed();
      const d = await s.want("not asking any more", (x) => x.power.state === "idle");
      ok(d.power.detail.last === null, "nothing ran", d.power.detail.last);
    });
    await w.close();
  });

  for (const motion of ["reduced", "none"]) {
    await t.shell(`motion-${motion}`, { config: { appearance: { motion }, bar: { tiles: TILES } } }, async (s) => {
      await t.test(`motion ${motion}: a panel never slides`, async () => {
        const seen = [];
        s.ipc("popover", "battery", "");
        const end = Date.now() + 1500;
        while (Date.now() < end) { const p = panel(s.dump()); if (p.phase) seen.push(p.progress); if (p.phase === "open") break; }
        ok(seen.length > 0 && seen.every((v) => v === 0 || v === 1), "only at rest or open, nothing between", seen);
        await s.opened("battery");
        await key("Escape");
        await s.closed();
      });
    });
  }

  // The focus engine on its own (PopoverCore in a plain window): long lists, scrolling, roles.
  const dir = join(OUT, "popover-host");
  rmSync(dir, { recursive: true, force: true });
  cpSync(join(REPO, "tests/headless/popover-host"), dir, { recursive: true });
  cpSync(join(REPO, "presentation/common"), join(dir, "common"), { recursive: true });
  const p = child(QS, ["-p", dir]);
  const call = (fn) => { const r = spawnSync("qs", ["ipc", "--pid", String(p.pid), "call", "core", fn], { encoding: "utf8" }); return r.status === 0 ? r.stdout.trim() : ""; };
  const st = () => { try { return JSON.parse(call("state")); } catch { return null; } };
  const to = (what, fn) => eventually(what, () => { const x = st(); return x && fn(x) && x; });
  await t.test("focus engine: starts on the first enabled button; Up and Down run their roles", async () => {
    await to("the test window is up", () => true);
    call("open");
    await to("focus on the first button", (x) => x.focus === "ask");
    await key("Up"); await key("Down");
    await to("both ran", (x) => JSON.stringify(x.calls.slice(0, 2)) === '["step {\\"delta\\":1}","step {\\"delta\\":-1}"]');
  });
  await t.test("focus engine: Tab visits every button once, in order, and scrolls to it; Shift+Tab goes back", async () => {
    const seen = [];
    for (let i = 0; i < 40; i++) {
      const at = st().focus;
      if (seen.includes(at)) break;
      seen.push(at);
      ok(st().focusInView, `${at} is in view`);
      await key("Tab");
      await to("the focus moves", (x) => x.focus !== at);
    }
    same(seen, ["ask", ...[0, 1, 2].flatMap((g) => [0, 1, 2, 3, 4].map((i) => `pick {"s":${g},"i":${i}}`))], "order");
    const at = st().focus;
    await key("ISO_Left_Tab");
    await to("back one", (x) => x.focus === seen.at(seen.indexOf(at) - 1));
  });
  await t.test("focus engine: when the list changes the focus goes to the first, the safe one; Esc asks to close", async () => {
    for (let i = 0; i < 40 && st().focus !== "ask"; i++) await key("Tab");
    await key("Return");
    await to("on cancel", (x) => x.focus === "cancel");
    await key("Escape");
    await to("closing", (x) => x.calls.includes("closePopover") && x.active === false);
    const bad = p.text.split("\n").filter((l) => /\b(WARN|ERROR)\b/.test(l) && !/built against|host portal/.test(l));
    ok(bad.length === 0, "no warnings", bad);
  });
  p.kill();
}
