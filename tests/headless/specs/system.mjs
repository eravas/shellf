// The system tile: its header shows or hides the machine's figures, which are read only while shown.
import { ok, key, pointer } from "../lib/spec.mjs";
import { module_ } from "../lib/shell.mjs";

const shown = (d) => d.system.detail.expanded === true && ["cpu", "memory", "disk"].every((k) => typeof d.system.detail[k] === "number");

export default async function (t) {
  await t.shell("system", { config: { bar: { tiles: ["clock", "decor", "system"] } } }, async (s) => {
    await t.test("starts collapsed, reading nothing", () => {
      const { state, detail } = s.dump().system;
      ok(state === "collapsed" && detail.cpu === null && detail.memory === null, "no figures", detail);
    });
    await t.test("a click on the header shows the figures; clicks elsewhere and other panels leave them", async () => {
      await s.click("system");
      await s.want("CPU, memory and disk", shown);
      await pointer.click(s.away());
      await s.open("battery");
      await s.reset();
      ok(shown(s.dump()), "still shown");
      ok(module_(await s.settled(), "power").hidden === false, "the tile's own modules stay");
    });
    await t.test("the keyboard reaches the header and switches it back; it has no panel", async () => {
      await s.toModule("system");
      await key("Return");
      await s.want("collapsed", (d) => d.system.state === "collapsed");
      await key("Escape");
      ok(s.ipc("popover", "system", "") === "refused", "no panel of its own");
    });
  });
}
