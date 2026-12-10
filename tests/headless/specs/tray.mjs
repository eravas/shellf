// The tray: a real StatusNotifier item before and after the shell starts, and clicks that reach it.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { REPO, OUT, ok, same, sh, sleep, readText, eventually, child } from "../lib/spec.mjs";

const calls = join(OUT, "sni-calls.log");
const said = () => readText(calls);
async function item(id) {
  const n = (said().match(/started/g) ?? []).length;
  const p = child("python3", [join(REPO, "tests/headless/fakes/sni-item.py"), calls, id]);
  await eventually(`item ${id} starts: ${p.text}`, () => (said().match(/started/g) ?? []).length > n, 8000);
  return p;
}
const keys = (d) => d.tray.detail.items.map((i) => i.key);

export default async function (t) {
  writeFileSync(calls, "");
  const first = await item("early");
  const expect = [/shellf: tray \w+: (no tray item|menu needs)/,
    // The menu opened by IPC has no input event behind it, and Wayland refuses its grab.
    /Failed to create grabbing popup/, /Cannot attach popup .* not an xdg_popup/];
  await t.shell("tray", { config: { bar: { tiles: ["clock", "decor", "tray"] } }, expect }, async (s) => {
    await t.test("the shell is the watcher; an item that started before it registers", async () => {
      const d = await s.want("one item", (x) => x.tray.state === "ok" && keys(x).length === 1);
      const i = d.tray.detail.items[0];
      ok(i.key === "early#1" && i.title === "shellf test item" && i.icon !== "" && i.hasMenu === true, "its fields", i);
      ok(new RegExp(`^PID=${s.proc.pid}$`, "m").test(sh("busctl", ["--user", "status", "org.kde.StatusNotifierWatcher"])), "this shell owns the watcher's name");
      await sleep(1700);   // past the watcher probe
      ok(s.dump().tray.detail.error === "", "the probe found no fault");
    });
    await t.test("actions reach the item; an unknown item, or a menu with no place, is refused", async () => {
      for (const [action, arg, re] of [["activate", {}, /^Activate /m], ["secondaryActivate", {}, /^SecondaryActivate /m], ["scroll", { delta: 120 }, /^Scroll 120 vertical$/m],
        ["menu", { x: 60, y: 10 }, /^menu\.(GetLayout|AboutToShow)/m]]) {
        ok(s.act("tray", action, Object.assign({ key: "early#1" }, arg)) === "ok", `${action} is accepted`);
        await eventually(`${action} reaches the item`, () => re.test(said()));
      }
      same([s.act("tray", "activate", { key: "nope#1" }), s.act("tray", "menu", { key: "early#1" })], ["refused", "refused"], "answers");
    });
    await t.test("items come, ask for attention, and go", async () => {
      first.tell("attention");
      await s.want("a notice", (d) => d.tray.level === "notice");
      const second = await item("late");
      await s.want("two items", (d) => keys(d).length === 2);
      first.tell("quit");
      await s.want("the first is gone", (d) => keys(d).join() === "late#1");
      second.tell("quit");
      await s.want("empty, and says so", (d) => d.tray.state === "empty" && d.tray.label !== "");
    });
    const many = [];
    for (let i = 0; i < 9; i++) many.push(await item(`item${i}`));
    await t.test("a click opens the tray, all of it, and each icon there answers the pointer", async () => {
      await s.want("nine items", (d) => keys(d).length === 9);
      await s.click("tray");
      const d = await s.opened("tray");
      for (const k of keys(d)) await s.find(`tray:${k}`);
      for (const [button, re] of [["left", /^Activate /gm], ["middle", /^SecondaryActivate /gm]]) {
        const n = (said().match(re) ?? []).length;
        await s.click("tray:item7#1", button);
        await eventually(`${button} click reaches an item`, () => (said().match(re) ?? []).length === n + 1);
      }
    });
    for (const p of many) p.tell("quit");
    await s.want("all gone", (d) => d.tray.state === "empty");
  });
}
