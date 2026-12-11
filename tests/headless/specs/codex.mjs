// The Codex: its chapters by name, number and arrow, where it opens from, and leaving it.
import { join } from "node:path";
import { OUT, ok, same, key, type, eventually, pointer, readJson } from "../lib/spec.mjs";
import { bar, panel } from "../lib/shell.mjs";
import { reserved, laidOut } from "../lib/rules.mjs";

const CHAPTERS = ["almanac", "aether", "familiars", "resonance", "illumination", "binding", "colophon"];

export default async function (t) {
  await t.shell("codex", { config: { bar: { tiles: ["clock", "decor", "bluetooth", "network"] } } }, async (s) => {
    const on = (ch) => s.want(`open on ${ch}`, (d) => d.codex.open && d.codex.chapter === ch && panel(d).phase === "open");
    await t.test("every chapter opens by name", async () => {
      for (const ch of CHAPTERS) { ok(s.ipc("codex", ch) === "open", `${ch} answers`); await on(ch); }
    });
    await t.test("the clock opens it on the almanac; number keys and arrows turn it; q closes it where letters aren't typing", async () => {
      await s.click("clock");
      await on("almanac");
      await key("3");
      await on(CHAPTERS[2]);
      await key("Down");
      await on(CHAPTERS[3]);
      await key("q");
      await s.never("a letter closes a page that is typed on", (d) => !d.codex.open, 400);
      await key("Down");
      await on("illumination");
      await key("7");
      await on("colophon");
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

  // The Binding page: the edge, chosen, followed, remembered, and given back to the config.
  const home = join(OUT, "codex-edge-home"), opts = { writesThemeIn: home, env: { SHELLF_STATE_DIR: join(home, "state") } };
  const cfg = (edge) => ({ bar: { edge, tiles: ["clock", "decor", "power"] } });
  const onEdge = (s, e) => s.want(`the bar is on the ${e}`, (d) => d.edge === e && bar(d) && d.codex.open && d.codex.chapter === "binding" && panel(d).phase === "open");
  await t.shell("edge", Object.assign({ config: cfg("left") }, opts), async (s) => {
    const open = async () => { s.ipc("codex", "binding"); await s.opened("clock"); };
    await t.test("typed: the bar goes to each edge and the book stays open on the page", async () => {
      await open();
      for (const [from, to] of [["left", "top"], ["top", "bottom"], ["bottom", "right"], ["right", "left"]]) {
        await type(from);
        await key("Return");
        await s.want("inside", (d) => d.codex.prose.inside === "bar.edge");
        await type(to);
        await key("Return");
        await onEdge(s, to);
        reserved(to);
        await s.reset();
        laidOut(await s.settled());   // an open book pushes its neighbours away
        await open();
      }
    });
    await t.test("by pointer", async () => {
      await open();
      await s.click("word:bar.edge");
      await s.click("word:bar.edge.bottom");
      await onEdge(s, "bottom");
      await eventually("saved", () => readJson(join(home, "state/bar.json")).edge === "bottom");
    });
  });
  await t.shell("edge-again", Object.assign({ config: cfg("left") }, opts), async (s) => {
    await t.test("remembered at the next start, until bar.edge is edited", async () => {
      ok(s.dump().edge === "bottom", "still on the bottom", s.dump().edge);
      s.writeConfig(cfg("right"));
      await s.want("the config's", (d) => d.edge === "right");
      s.writeConfig(cfg("left"));
      await s.want("and it stays the config's", (d) => d.edge === "left");
    });
  });

  // The Sound page, on the wpctl stub: sound at 40, the microphone at 70.
  await t.shell("sound", { config: { bar: { tiles: ["clock", "decor", "power"] }, dryRun: false } }, async (s) => {
    const open = async () => { s.ipc("codex", "resonance"); return s.want("the page is written", (d) => d.codex.prose?.words.length === 5 && panel(d).phase === "open"); };
    const prose = (what, f) => s.want(what, (d) => f(d.codex.prose));
    const at = (c, p) => s.want(`${c} is at ${p}`, (d) => d[c].detail.percent === p);
    await t.test("typing a word and Enter uses it; the word it turns into is still chosen", async () => {
      await open();
      await type("p");
      await prose("one word left", (p) => p.at === "volume.mute");
      await key("Return");
      await s.want("muted", (d) => d.volume.state === "muted");
      await prose("it reads otherwise", (p) => p.words.some((w) => w.id === "volume.mute" && w.text === "silenced") && p.at === "volume.mute");
      await key("Return");
      await s.want("and back", (d) => d.volume.state === "ok");
    });
    await t.test("inside a level the arrows step it and a number sets it; digits don't turn the page", async () => {
      await open();
      await type("70");
      await key("Return");
      await prose("inside", (p) => p.inside === "microphone.level");
      await key("Up");
      await at("microphone", 75);
      await type("33");
      await key("Return");
      const d = await at("microphone", 33);
      ok(d.volume.detail.percent === 40 && d.codex.chapter === "resonance", "only the microphone, same page", d.codex);
    });
    await t.test("Esc lets go of the word first, then closes the book", async () => {
      await open();
      await type("lis");
      await prose("chosen", (p) => p.at === "microphone.mute");
      await key("Escape");
      await prose("let go", (p) => p.at === "" && p.typed === "");
      await key("Escape");
      await s.closed();
    });
    await t.test("by pointer: a word is clicked, a level scrolled; the quadrant sets what is under it", async () => {
      await open();
      await s.click("word:microphone.mute");
      await s.want("muted", (d) => d.microphone.state === "muted");
      const was = s.dump().volume.detail.percent;
      await s.wheel("word:volume.level", -1);
      await s.want("one step down", (d) => d.volume.detail.percent === was - 5);
      const q = bar(s.dump()).targets.find((x) => x.role === "quadrant");
      await pointer.click({ x: q.x + q.width * 0.12, y: q.y + q.height * 0.12 });   // upright, on the limb
      await s.want("nearly all the way up", (d) => d.volume.detail.percent > 90);
    });
    await t.test("the mixer is opened and the book put away", async () => {
      await open();
      await type("mix");
      await key("Return");
      await eventually("pavucontrol-qt starts", () => /^pavucontrol-qt/m.test(s.calls()));
      await s.closed();
    });
  });
}
