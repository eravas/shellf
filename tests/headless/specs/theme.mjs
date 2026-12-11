// Light and dark: switching, what follows, and what a restart remembers. Writes for real, so it runs
// in a config home of its own (the harness turns the dry run off for nothing else).
import { cpSync, existsSync, mkdirSync, readlinkSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { encodePng } from "../../../scripts/lib/png.mjs";
import { REPO, OUT, ok, same, sh, readJson, readText, child, eventually } from "../lib/spec.mjs";
import { stubPath } from "../lib/shell.mjs";

const DOT = [process.env.SHELLF_DOTFILES, join(REPO, "..")].find((d) => d && existsSync(join(d, "stow")));

export default async function (t) {
  await t.shell("theme", { config: { appearance: { scheme: "light" }, bar: { tiles: ["clock", "decor", "theme"] } } }, async (s) => {
    await t.test("switches by IPC and by a click on its tile", async () => {
      same([s.ipc("theme", "toggle"), s.ipc("theme", "toggle"), s.ipc("theme", "dark"), s.ipc("theme", "light")], ["dark", "light", "dark", "light"], "answers");
      ok(/^refused/.test(s.ipc("theme", "sepia")), "an unknown scheme is refused");
      await s.click("theme");
      await s.want("dark", (d) => d.tokens.scheme === "dark");
      await s.click("theme");
      await s.want("light", (d) => d.tokens.scheme === "light");
    });
  });

  if (!DOT) { t.skip("other programs follow, and a restart remembers", "dotfiles repo not found; set SHELLF_DOTFILES"); return; }
  const home = join(OUT, "theme-home"), state = join(OUT, "theme-state"), bin = join(OUT, "theme-bin");
  for (const d of [home, state, bin]) mkdirSync(d, { recursive: true });
  for (const app of ["qt6ct", "rofi", "waybar", "mango", "hypr", "foot"]) cpSync(join(DOT, "stow", app, ".config", app), join(home, app), { recursive: true });
  for (const p of ["gsettings", "systemctl"]) writeFileSync(join(bin, p), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  const opts = { config: { appearance: { scheme: "light" } }, writesThemeIn: home, env: { SHELLF_STATE_DIR: state }, path: stubPath(bin) };
  const follows = { "rofi/colors.rasi": "colors-dark.rasi", "waybar/colors.css": "colors-dark.css", "mango/colors.conf": "colors-dark.conf", "hypr/colors.lua": "colors-dark.lua", "hypr/hyprlock-colors.conf": "hyprlock-colors-dark.conf", "foot/colors.ini": "colors-dark.ini" };
  await t.shell("theme-follow", opts, async (s) => {
    await t.test("the other programs' colours follow, and the choice is saved", async () => {
      ok(s.ipc("theme", "dark") === "dark", "dark");
      await eventually("every link points at the dark file", () => Object.entries(follows).every(([link, to]) => readlinkSync(join(home, link)) === to), 10000);
      await eventually("saved", () => readJson(join(state, "theme.json"))?.scheme === "dark");
    });
  });
  const dir = join(OUT, "theme-wallpapers");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "blue.png"), encodePng(32, 32, (x, y) => [x * 2, 40 + y, 255, 255]));
  let foot = "";
  try { foot = sh("sh", ["-c", "command -v foot"]).trim(); } catch { /* not installed */ }
  if (!foot) t.skip("foot's windows follow", "foot is not installed");
  else await t.shell("theme-foot", Object.assign({}, opts, { env: Object.assign({ SHELLF_WALLPAPER_DIR: dir }, opts.env), expect: [/shellf wallpaper:/] }), async (s) => {
    // foot's config includes a file under ~, so it gets a home whose .config is the test's.
    const own = join(OUT, "foot-home"), said = join(OUT, "foot-said"), ask = join(OUT, "ask.sh");
    mkdirSync(own, { recursive: true });
    symlinkSync(home, join(own, ".config"));
    // Asks its terminal for the background colour, over and over, as an app in the window would.
    writeFileSync(ask, `#!/bin/sh\nstty raw -echo min 0 time 3\nwhile :; do printf '\\033]11;?\\033\\\\'; dd bs=64 count=1 2>/dev/null | sed -n 's/.*\\(rgb:[0-9a-f/]*\\).*/\\1/p' > "${said}.new"; [ -s "${said}.new" ] && mv "${said}.new" "${said}"; done\n`, { mode: 0o755 });
    const colour = (scheme) => { const [, h] = new RegExp(`\\[colors-${scheme}\\][^[]*?background=([0-9a-f]{6})`).exec(readText(join(home, `foot/colors-${scheme}.ini`))); return h; };
    const shows = (scheme) => eventually(`the window's background is the ${scheme} one (${colour(scheme)}; it says ${readText(said)})`,
      () => readText(said).replace(/rgb:|\s/g, "").split("/").map((x) => x.slice(0, 2)).join("") === colour(scheme), 8000);
    const env = Object.assign({}, process.env, { HOME: own, XDG_CONFIG_HOME: home });
    const w = child(foot, ["-c", join(home, "foot/foot.ini"), "sh", ask], { env });
    await t.test("an open foot window follows light and dark, and a palette newer than the one it started with", async () => {
      await shows("dark");
      s.ipc("theme", "light");
      await shows("light");
      s.ipc("theme", "dark");
      await shows("dark");
      // Newer colours than foot has read: the ones of a wallpaper.
      const had = colour("dark");
      s.writeConfig({ appearance: { scheme: "light", palette: "wallpaper" }, wallpaper: { dir } });
      await eventually("the file has new colours", () => colour("dark") !== had, 10000);
      await shows("dark");
      ok(readText(join(home, "foot/sequences")).includes(`11;#${colour("dark")}`), "and the codes are kept for new windows");
    });
    w.kill();
  });
  await t.shell("theme-restart", opts, async (s) => {
    await t.test("after a restart the saved choice wins over the config's", () => ok(s.dump().tokens.scheme === "dark", "dark", s.dump().tokens.scheme));
  });
}
