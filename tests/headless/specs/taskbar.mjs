// The window list: which windows there are, and switching, closing and finding them by pointer and keys.
import { ok, key, appWindow, pointer } from "../lib/spec.mjs";
import { module_, panel } from "../lib/shell.mjs";

const items = (d) => d.taskbar.detail.items;
const by = (d, title) => items(d).find((i) => i.title === title);
const active = (d) => items(d).find((i) => i.activated)?.key;

export default async function (t) {
  await t.shell("taskbar", { config: { bar: { tiles: ["clock", "decor", "windows"] } }, expect: [/shellf: taskbar \w+: .*no taskbar item/] }, async (s) => {
    await t.test("with no window it is empty and off the bar", () => ok(s.dump().taskbar.state === "empty" && module_(s.dump(), "taskbar").hidden, "hidden", s.dump().taskbar.state));
    const small = { width: 220, height: 140 };
    const a = await appWindow("Alpha", small), b = await appWindow("Beta", small);
    const other = async () => { const d = await s.want("one window is active", active); return items(d).find((i) => !i.activated); };

    await t.test("windows appear, one of them active", async () => {
      const d = await s.want("both", (x) => by(x, "Alpha") && by(x, "Beta") && active(x));
      ok(items(d).filter((i) => i.activated).length === 1 && !module_(await s.settled(), "taskbar").hidden, "one active, on the bar");
    });
    await t.test("a click on a window's icon activates it; an unknown window is refused", async () => {
      const w = await other();
      await s.click(`window:${w.key}`);
      await s.want("active", (d) => active(d) === w.key);
      ok(s.act("taskbar", "activate", { key: "nope#1" }) === "refused", "refused");
    });
    await t.test("right click opens the panel; a click on a card there activates that window and closes it", async () => {
      const w = await other();
      await s.click(`window:${w.key}`, "right");
      await s.opened("taskbar");
      await s.click(`card:${w.key}`);
      await s.closed();
      await s.want("active", (d) => active(d) === w.key);
    });
    const more = [];
    for (const n of ["Gamma", "Delta", "Epsilon", "Zeta", "Eta", "Theta", "Iota", "Kappa"]) more.push(await appWindow(n, small));
    await t.test("more windows than fit: the panel scrolls, and the keyboard picks one", async () => {
      await s.want("all listed", (d) => items(d).length === 10);
      const was = active(await s.want("one is active", active));
      const d = await s.open("taskbar"), p = panel(d);
      ok(p.contentWidth > p.viewWidth, "more than fits", [p.contentWidth, p.viewWidth]);
      const at = { x: p.body.x + p.body.width / 2, y: p.body.y + p.body.height / 2 };
      await pointer.wheel(at, 9);      // to the start, wherever it opened
      const x0 = panel(await s.settled()).scrollX;
      await pointer.wheel(at, -2);
      await s.want("the wheel scrolls it", (x) => panel(x).scrollX > x0);
      await key("Right");
      await key("Return");
      await s.closed();
      await s.want("another window is active", (x) => active(x) && active(x) !== was);
    });
    for (const w of more) await w.close();
    await t.test("middle click closes that window and leaves the others", async () => {
      const d = await s.want("two left", (x) => items(x).length === 2);
      const alpha = by(d, "Alpha").key, beta = by(d, "Beta").key;
      await s.click(`window:${beta}`, "middle");
      await s.want("only Alpha is left", (x) => items(x).map((i) => i.key).join() === alpha);
    });
    await a.close(); await b.close();
    await t.test("after the last window it is empty again", () => s.want("hidden", (d) => d.taskbar.state === "empty" && module_(d, "taskbar").hidden));
  });
}
