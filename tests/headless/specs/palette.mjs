// Colours from the wallpaper: made, followed, remade, dropped. What they should be like (readable,
// alarms still red) is tests/model/palette.test.mjs; here only that the right thing happens.
import { mkdirSync, writeFileSync, existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { encodePng } from "../../../scripts/lib/png.mjs";
import { REPO, OUT, ok, same, readJson } from "../lib/spec.mjs";
import { bar, stubPath } from "../lib/shell.mjs";

const dir = join(OUT, "wallpapers");
const picture = (name, rgb) => { const p = join(dir, name); writeFileSync(p, encodePng(64, 64, (x, y) => rgb.map((v) => Math.round(v * (0.3 + 0.7 * ((x + y) / 126)))).concat([255]))); return p; };

export default async function (t) {
  mkdirSync(dir, { recursive: true });
  const blue = picture("a-blue.png", [40, 90, 255]), green = picture("b green & more #2.png", [40, 220, 90]);
  const on = { appearance: { palette: "wallpaper" }, wallpaper: { dir } }, off = { appearance: { palette: "tokens" }, wallpaper: { dir } };
  // An awww that shows what it is told to.
  const bin = join(OUT, "bin"), now = join(OUT, "awww-shows"), env = { SHELLF_WALLPAPER_DIR: dir }, path = stubPath(bin);
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, "awww"), `#!/bin/sh\ncase $1 in\n    query) echo "HEADLESS-1: 1280x720, scale: 1, currently displaying: image: $(cat "${now}" 2>/dev/null)" ;;\n    img) for a; do case $a in /*) echo "$a" > "${now}" ;; esac; done ;;\nesac\n`, { mode: 0o755 });
  let shipped = "", fromBlue = "";

  await t.shell("palette", { config: off, env, path, expect: [/shellf (wallpaper|palette):/, /no-picture\.png/] }, async (s) => {
    const file = join(s.dir, "state/tokens.json"), accent = () => s.dump().tokens.accent;
    await t.test('"tokens": the design\'s own colours, nothing written, a request refused', () => {
      shipped = accent();
      ok(!existsSync(file) && /^refused/.test(s.ipc("palette", "")), "refused");
    });
    await t.test('"wallpaper": the colours change live and come from a valid file of their own', async () => {
      s.writeConfig(on);
      const d = await s.want("new colours", (x) => x.tokens.path === file && x.tokens.accent !== shipped);
      ok(d.tokens.ok && !d.tokens.fallback && d.tokens.notices.length === 0 && readJson(file).generated.image === blue, "made from the current wallpaper", readJson(file).generated);
      fromBlue = d.tokens.accent;
    });
    await t.test("another wallpaper, other colours, whatever is in its name", async () => {
      ok(s.act("wallpaper", "setWallpaper", { name: "b green & more #2.png" }) === "ok", "switched");
      await s.want("the green one's", (d) => ![shipped, fromBlue].includes(d.tokens.accent) && readJson(file).generated.image === green);
    });
    await t.test("appearance.harmony: made again by the new rule", async () => {
      const was = readFileSync(file, "utf8");
      s.writeConfig({ appearance: { palette: "wallpaper", harmony: "monochrome" }, wallpaper: { dir } });
      await s.want("made again", () => readFileSync(file, "utf8") !== was && readJson(file).generated.harmony === "monochrome");
      s.writeConfig(on);
      await s.want("and back", () => readFileSync(file, "utf8") === was);
    });
    await t.test("the Codex's Illumination page switches the wallpaper, and light and dark; it has no toggle", async () => {
      s.ipc("codex", "illumination");
      await s.opened("clock");
      await s.click('do:setWallpaper {"name":"a-blue.png"}');
      await s.want("the blue one, and its colours", (d) => d.wallpaper.detail.current === "a-blue.png" && d.tokens.accent === fromBlue);
      await s.click('do:set {"scheme":"dark"}');
      const d = await s.want("dark", (x) => x.tokens.scheme === "dark");
      ok(!bar(d).targets.some((x) => x.role.startsWith("do:toggle")), "no toggle row");
      ok(s.ipc("popover", "wallpaper", "") === "refused", "and no panel of its own");
      s.ipc("theme", "light");
    });
    await t.test("by hand, from any picture; `shellf tokens` names the file in use", async () => {
      const sh_ = (...a) => spawnSync("sh", [join(REPO, "dist/shellf"), ...a], { encoding: "utf8", env: Object.assign({}, process.env, { SHELLF_PID: String(s.proc.pid), SHELLF_STATE_DIR: join(s.dir, "state") }) });
      same([sh_("palette", blue).status, sh_("palette", "/nonexistent.png").status, sh_("tokens").stdout.trim()], [0, 2, file], "exit codes, path");
      await s.want("blue again", (d) => d.tokens.accent === fromBlue);
    });
    await t.test("a file that is no picture changes nothing and is reported", async () => {
      const bad = join(OUT, "no-picture.png");
      writeFileSync(bad, "not an image");
      s.ipc("palette", bad);
      const d = await s.want("reported", (x) => /no-picture\.png/.test(x.theme.detail.lastError), 8000);
      ok(d.tokens.accent === fromBlue, "the colours stay");
    });
    await t.test("a theme of its own beside the picture: used when it appears, followed, reported when broken, dropped when it goes", async () => {
      const theme = join(dir, "a-blue-tokens.json"), write = (accent) => writeFileSync(theme, JSON.stringify({ schemes: { light: { color: { accent } } } }));
      const lower = (d) => String(d.tokens.accent).toLowerCase();
      write("#123456");
      await s.want("used", (d) => lower(d) === "#123456" && d.theme.detail.palette.curated === theme);
      write("#654321");
      await s.want("an edit shows", (d) => lower(d) === "#654321");
      writeFileSync(theme, "{ broken");
      const d = await s.want("reported", (x) => x.theme.detail.lastError.includes("a-blue-tokens.json"));
      ok(lower(d) === "#654321", "the colours stay");
      s.act("wallpaper", "setWallpaper", { name: "b green & more #2.png" });
      await s.want("another picture has its own colours", (x) => readJson(file).generated.image === green && x.theme.detail.palette.curated === "" && !x.theme.detail.lastError);
      write("#123456");
      s.act("wallpaper", "setWallpaper", { name: "a-blue.png" });
      await s.want("and back to the theme", (x) => lower(x) === "#123456");
      rmSync(theme);
      await s.want("derived again", (x) => x.tokens.accent === fromBlue && x.theme.detail.palette.curated === "");
    });
    await t.test('back to "tokens": the file goes and the design\'s colours are back', async () => {
      s.writeConfig(off);
      await s.want("the design's", (d) => d.tokens.accent === shipped && !existsSync(file));
    });
  });

  // At the next start: there from the first frame, and not made again for nothing.
  const state = join(OUT, "palette-state");
  const opts = { config: on, path, env: Object.assign({ SHELLF_STATE_DIR: state }, env), expect: [/shellf wallpaper:/] };
  await t.shell("palette-first", opts, (s) => s.want("made", () => existsSync(join(state, "tokens.json"))));
  await t.shell("palette-again", opts, async (s) => {
    await t.test("a restart uses the colours at once and doesn't make them again", async () => {
      const file = join(state, "tokens.json"), text = readFileSync(file, "utf8");
      ok(s.dump().tokens.path === file, "in use");
      await s.never("it is written again", () => readFileSync(file, "utf8") !== text, 1500);
    });
  });
}
