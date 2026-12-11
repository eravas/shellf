// The shell as shipped: no config, and the owner's own session config. Nothing is assumed about
// what is on the bar, only that whatever is there works.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { REPO, ok, same, key } from "../lib/spec.mjs";
import { bar, components } from "../lib/shell.mjs";

const session = [process.env.SHELLF_DOTFILES, join(REPO, "..")].filter(Boolean)
  .map((d) => join(d, "stow/shellf/.config/shellf/config.json")).find(existsSync);

export default async function (t) {
  await t.shell("no-config", { config: null, expect: [/shellf: \w+ \w+: /] }, async (s) => {
    await t.test("every component answers with something to show", () => {
      const blank = components(s.dump()).filter(([, c]) => c.state === "" || (c.label === "" && c.state !== "off")).map(([k]) => k);
      same(blank, [], "components with a blank state or label");
    });
    await t.test("the shipped tokens load, not the fallback", () => {
      const k = s.dump().tokens;
      ok(k.ok && !k.fallback && k.notices.length === 0, "tokens load with no notice", k);
    });
    await t.test("IPC refuses what it doesn't know", () => {
      same([s.act("nope", "x"), s.act("volume", "nope"), s.ipc("popover", "nope", ""), s.ipc("key", "nope", "up"), s.ipc("key", "volume", "sideways")],
        Array(5).fill("refused"), "answers");
      ok(s.ipc("invoke", "volume", "step", "{not json") === "refused", "a malformed argument is refused");
    });
    await t.test("the shellf command's exit code tells a bind what happened: 0 ok, 1 refused, 2 invalid", () => {
      const run = (...a) => spawnSync("sh", [join(REPO, "dist/shellf"), "ipc", "call", "shellf", ...a],
        { timeout: 5000, env: Object.assign({}, process.env, { SHELLF_PID: String(s.proc.pid) }) }).status;
      same([run("key", "volume", "up"), run("key", "nope", "up"), run("nosuchfunction"), run("key", "volume")], [0, 1, 2, 2], "exit codes");
    });
    await t.test("compact and back, over IPC", async () => {
      same([s.ipc("bar", "compact"), s.dump().bar.compact, s.ipc("bar", "toggle"), s.dump().bar.compact], ["compact", true, "expanded", false], "answers and state");
      ok(/^refused/.test(s.ipc("bar", "sideways")), "an unknown mode is refused");
    });
    await t.test("the keyboard walks every module on the bar, whatever is on it, and lets go", async () => {
      ok(s.ipc("bar", "focus") === "focused", "the bar takes the focus");
      const there = [...new Set(bar(await s.settled()).regions.filter((r) => !r.hidden && r.width > 0 && r.height > 0).map((r) => r.name))];
      for (const name of there) await s.toModule(name);
      await key("Escape");
      await s.want("Esc gives the focus back", (d) => bar(d).focused === "");
    });
  });

  if (!session) t.skip("the session's own config", "dotfiles repo not found; set SHELLF_DOTFILES");
  else await t.shell("session-config", { config: readFileSync(session, "utf8"), notifications: true }, async (s) => {
    await t.test("the session's config has no errors", () => ok(s.dump().config.state === "ok", "config state ok", s.dump().config.detail));
  });

  // What the session hands to other programs goes off and leaves nothing behind.
  await t.shell("handed-off", { config: { notifications: { enabled: false }, storage: { enabled: false }, polkit: { enabled: false } } }, async (s) => {
    await t.test("switched-off services are off, not errors, and not on the bar", () => {
      const d = s.dump();
      same(["notifications", "storage", "polkit"].map((k) => d[k].state), ["off", "off", "off"], "states");
      ok(!bar(d).regions.some((r) => ["notifications", "storage", "polkit"].includes(r.name) && !r.hidden), "none is shown");
    });
  });
}
