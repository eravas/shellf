// The config file and the tokens file: live reload, mistakes, and what is kept when they break.
import { writeFileSync, readFileSync, mkdirSync, rmSync, renameSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { REPO, OUT, ok, same, sleep } from "../lib/spec.mjs";
import { FLIP } from "../lib/rules.mjs";

const TOKENS = join(REPO, "presentation/ui/tokens.json");

export default async function (t) {
  await t.shell("config", { config: { bar: { edge: "right" } }, expect: [/shellf config:/, FLIP] }, async (s) => {
    await t.test("invalid JSON shows an error and keeps the last good config", async () => {
      for (const broken of ['{ "bar": { "edge": "left" ', '{ /* comment */ "bar": { "edge": "left" } }']) {
        s.writeConfig(broken);
        const d = await s.want("config error", (x) => x.config.state === "error" && /last good/.test(x.config.detail.error));
        ok(d.edge === "right", "the edge is still the last good one", d.edge);
        s.writeConfig({ bar: { edge: "right" } });
        await s.want("fixed: the error clears", (x) => x.config.state === "ok");
      }
    });
    await t.test("// comments are fine", async () => {
      s.writeConfig('{ // a comment\n "bar": { "edge": "top" } // and another\n}');
      await s.want("applied, no error", (d) => d.config.state === "ok" && d.edge === "top");
    });
    await t.test("a bad value falls back alone and the error names its key; rename-over writes are seen", async () => {
      s.writeConfig({ bar: { edge: "center" }, clock: { format: "HH" } }, { atomic: true });
      const d = await s.want("config error", (x) => x.config.state === "error" && /bar\.edge/.test(x.config.detail.error));
      ok(d.edge === "left" && /^\d\d$/.test(d.clock.label), "the default edge, and the good value beside it", [d.edge, d.clock.label]);
      s.writeConfig({ bar: { edge: "right" } }, { atomic: true });
      await s.want("still watched after the rename", (x) => x.config.state === "ok" && x.edge === "right");
    });
  });

  const real = join(OUT, "cfg-repo", "config.json"), link = join(OUT, "cfg-link", "config.json");
  for (const f of [real, link]) mkdirSync(join(f, ".."), { recursive: true });
  const put = (edge) => writeFileSync(real, JSON.stringify({ bar: { edge } }));
  put("right");
  symlinkSync(real, link);
  await t.shell("linked", { config: null, cfgPath: link, expect: [FLIP] }, async (s) => {
    const edge = (e) => s.want(`the edge is ${e}`, (d) => d.config.state !== "error" && d.edge === e);
    await t.test("a linked config: its file can be edited, renamed over, or removed and written again", async () => {
      await edge("right");
      put("top");
      await edge("top");
      for (const e of ["bottom", "right"]) {   // twice: still watched after the first
        writeFileSync(`${real}.new`, JSON.stringify({ bar: { edge: e } }));
        renameSync(`${real}.new`, real);
        await edge(e);
      }
      for (const e of ["bottom", "top"]) {     // what git checkout does
        rmSync(real);
        await sleep(100);
        ok(s.dump().edge !== "left", "missing for a moment changes nothing");
        put(e);
        await edge(e);
      }
    });
    await t.test("removed for good: the defaults; and picked up when it returns", async () => {
      rmSync(real);
      await edge("left");
      put("right");
      await edge("right");
    });
  });

  for (const [name, dir] of [["its folder exists", join(OUT, "cfg-existing")], ["nor does its folder", join(OUT, "cfg-new", "shellf")]]) {
    if (name === "its folder exists") mkdirSync(dir, { recursive: true }); else mkdirSync(join(dir, ".."), { recursive: true });
    await t.shell(`no-file-${name.replace(/\W/g, "-")}`, { config: null, cfgPath: join(dir, "config.json") }, async (s) => {
      await t.test(`no config file (${name}): defaults, then picked up once created`, async () => {
        ok(s.dump().config.state === "absent", "state absent", s.dump().config.state);
        mkdirSync(dir, { recursive: true });
        s.writeConfig({ bar: { edge: "right" } });
        await s.want("picked up", (d) => d.config.state === "ok" && d.edge === "right");
      });
    });
  }

  const tokens = (file, text) => { const p = join(OUT, file); writeFileSync(p, text); return { SHELLF_TOKENS_PATH: p }; };
  await t.shell("broken-tokens", { env: tokens("tokens-broken.json", "{not json"), expect: [/token/i] }, async (s) => {
    await t.test("an unreadable tokens.json: built-in tokens, and a notice that says so", () => {
      const k = s.dump().tokens;
      ok(k.ok && k.fallback === true && k.notices.length > 0, "fallback with a notice", k);
    });
  });
  const odd = JSON.parse(readFileSync(TOKENS, "utf8"));
  odd.glyphs[0] = "#####/#####";
  Object.assign(odd.decor, { barPattern: "dots", platePattern: "checker", clockPattern: "corners", workspacePattern: "stripes", dockPattern: "plusCorners" });
  await t.shell("odd-tokens", { env: tokens("tokens-odd.json", JSON.stringify(odd)), expect: [/glyph for workspace 1 is malformed/] }, async (s) => {
    await t.test("one malformed glyph is logged once and spoils nothing else; every pattern draws", () => {
      same([s.dump().tokens.ok, s.dump().tokens.fallback, (s.log.match(/glyph for workspace 1 is malformed/g) ?? []).length], [true, false, 1], "ok, fallback, log lines");
    });
  });
}
