// The windows that aren't the bar: the cheat sheet and the launcher's flash.
import { ok, same, key, sleep } from "../lib/spec.mjs";
import { bar } from "../lib/shell.mjs";

export default async function (t) {
  await t.shell("overlays", { config: { bar: { tiles: ["clock", "decor", "battery"] } } }, async (s) => {
    await t.test("the cheat sheet opens and closes by IPC, and by Esc", async () => {
      ok(s.ipc("cheatsheet") === "open" && s.dump().cheatsheet.open, "open");
      ok(s.ipc("cheatsheet") === "closed" && !s.dump().cheatsheet.open, "closed");
      s.ipc("cheatsheet");
      await sleep(500);   // its window has to be mapped to take the keyboard
      await key("Escape");
      await s.want("closed by Esc", (d) => !d.cheatsheet.open);
    });
    await t.test("it and a panel take turns", async () => {
      await s.open("battery");
      s.ipc("cheatsheet");
      await s.want("the panel makes way", (d) => d.cheatsheet.open && bar(d).open === "");
      await s.open("battery");
      ok(!s.dump().cheatsheet.open, "and the cheat sheet for a panel");
    });
    await t.test("the flash runs once over the box it is given, then is gone; a malformed box is refused", async () => {
      same([s.ipc("invokeFlashAt", "300 150 400 200 14 1280 680"), s.dump().invokeFlash.active], ["ok", true], "started");
      await s.want("over", (d) => !d.invokeFlash.active, 3000);
      ok(s.ipc("invokeFlash") === "ok", "without a box too");
      await s.want("over", (d) => !d.invokeFlash.active, 3000);
      for (const box of ["1 2 x", "0 0 0 0 0 0 0", ""]) ok(/^refused/.test(s.ipc("invokeFlashAt", box)), `"${box}" is refused`);
      ok(!s.dump().invokeFlash.active, "and draws nothing");
    });
  });
}
