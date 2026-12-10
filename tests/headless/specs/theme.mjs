// Light and dark: switching, what follows, and what a restart remembers. Writes for real, so it runs
// in a config home of its own (the harness turns the dry run off for nothing else).
import { cpSync, existsSync, mkdirSync, readlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { REPO, OUT, ok, same, readJson, eventually } from "../lib/spec.mjs";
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
  for (const app of ["qt6ct", "rofi", "waybar", "mango", "hypr"]) cpSync(join(DOT, "stow", app, ".config", app), join(home, app), { recursive: true });
  for (const p of ["gsettings", "systemctl"]) writeFileSync(join(bin, p), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  const opts = { config: { appearance: { scheme: "light" } }, writesThemeIn: home, env: { SHELLF_STATE_DIR: state }, path: stubPath(bin) };
  const follows = { "rofi/colors.rasi": "colors-dark.rasi", "waybar/colors.css": "colors-dark.css", "mango/colors.conf": "colors-dark.conf", "hypr/colors.lua": "colors-dark.lua", "hypr/hyprlock-colors.conf": "hyprlock-colors-dark.conf" };
  await t.shell("theme-follow", opts, async (s) => {
    await t.test("the other programs' colours follow, and the choice is saved", async () => {
      ok(s.ipc("theme", "dark") === "dark", "dark");
      await eventually("every link points at the dark file", () => Object.entries(follows).every(([link, to]) => readlinkSync(join(home, link)) === to), 10000);
      await eventually("saved", () => readJson(join(state, "theme.json"))?.scheme === "dark");
    });
  });
  await t.shell("theme-restart", opts, async (s) => {
    await t.test("after a restart the saved choice wins over the config's", () => ok(s.dump().tokens.scheme === "dark", "dark", s.dump().tokens.scheme));
  });
}
