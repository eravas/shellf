// The Codex: its chapters by name, number and arrow, where it opens from, and leaving it.
import { ok, same, key } from "../lib/spec.mjs";
import { panel } from "../lib/shell.mjs";

const CHAPTERS = ["almanac", "aether", "familiars", "resonance", "illumination", "binding", "colophon"];

export default async function (t) {
  await t.shell("codex", { config: { bar: { tiles: ["clock", "decor", "bluetooth", "network"] } } }, async (s) => {
    const on = (ch) => s.want(`open on ${ch}`, (d) => d.codex.open && d.codex.chapter === ch && panel(d).phase === "open");
    await t.test("every chapter opens by name", async () => {
      for (const ch of CHAPTERS) { ok(s.ipc("codex", ch) === "open", `${ch} answers`); await on(ch); }
    });
    await t.test("the clock opens it on the almanac; number keys and arrows turn it; q closes it", async () => {
      await s.click("clock");
      await on("almanac");
      await key("3");
      await on(CHAPTERS[2]);
      await key("Down");
      await on(CHAPTERS[3]);
      await key("q");
      await s.closed();
    });
    await t.test("the IPC toggles it where it was left", async () => {
      s.ipc("codex", "familiars");
      await on("familiars");
      ok(s.ipc("codex", "") === "closed", "closes");
      await s.closed();
      ok(s.ipc("codex", "") === "open", "opens");
      await on("familiars");
    });
    await t.test("from a panel, its button folds the panel and opens its chapter", async () => {
      await s.open("bluetooth");
      await s.toButton("openCodex");
      await key("Return");
      await on("familiars");
      same([panel(s.dump()).component], ["clock"], "the Bluetooth panel is gone");
    });
  });
}
