// The authentication agent against a fake polkitd. PAM runs in the host's own helper for uid 65534
// (nobody), never the owner's account, whose failed-login count a wrong try would raise.
import { existsSync } from "node:fs";
import { ok, sh, key, type, sleep, eventually, world } from "../lib/spec.mjs";
import { bar } from "../lib/shell.mjs";

export const needs = ["polkit"];
const CANCELLED = "org.freedesktop.PolicyKit1.Error.Cancelled", WRONG = "wrong-pass-xyz", STRAY = "secret-xyz";
let nobody = false;
try { nobody = sh("getent", ["passwd", "65534"]).length > 0; } catch { /* none */ }
const pam = nobody && existsSync("/run/polkit/agent-helper.socket");

export default async function (t) {
  const polkitd = world.fakes.polkit;
  const reply = (cookie) => polkitd.events().find((e) => e.ev === "reply" && e.method === "BeginAuthentication" && e.cookie === cookie);
  const begin = (cookie, msg = "A test asks") => polkitd.tell(`begin ${cookie} 65534 org.shellf.test.${cookie} ${msg}`);
  const cfg = (timeoutMs) => ({ bar: { tiles: ["clock", "decor", "battery"] }, polkit: { enabled: true, timeoutMs } });
  const opts = { config: cfg(60000), polkit: true, secrets: [WRONG, STRAY], expect: [/shellf: polkit submit: /, /cancelled; a second request arrived/] };

  await t.shell("polkit", opts, async (s) => {
    const asking = (cookie) => s.want(`${cookie} is asked`, (d) => d.polkit.detail.actionId === `org.shellf.test.${cookie}` && d.windows.polkit.open && (!pam || ["prompt", "retry"].includes(d.polkit.state)), 10000);
    const over = (last) => s.want(`over: ${last}`, (d) => d.polkit.state === "idle" && d.polkit.detail.last === last, 8000);
    const cancelled = async (cookie) => { const r = await eventually(`polkitd gets an answer for ${cookie}`, () => reply(cookie)); ok(r.error === CANCELLED, "cancelled", r); };

    await t.test("the agent registers with polkitd", () => ok(polkitd.events().some((e) => e.ev === "register" && e.subject === "unix-session") && s.dump().polkit.state === "idle", "registered, idle"));
    await t.test("a request takes the screen over: message shown, panels closed, nothing else may open", async () => {
      await s.open("battery");
      begin("takeover", "Test wants to change something");
      const d = await asking("takeover");
      ok(d.polkit.detail.message === "Test wants to change something" && bar(d).open === "", "its message, and no panel", [d.polkit.detail.message, bar(d).open]);
      ok(["cheatsheet", "codex", "popover", "bar"].every((f) => /^refused/.test(s.ipc(...{ cheatsheet: ["cheatsheet"], codex: ["codex", ""], popover: ["popover", "battery", ""], bar: ["bar", "focus"] }[f]))), "everything else is refused");
      await sleep(500);
      if (pam) {
        await type(WRONG);
        await key("Return");
        await s.want("a wrong password asks again", (x) => x.polkit.state === "retry" && x.polkit.detail.failures === 1, 12000);
      }
      await key("Escape");
      await over("cancelled");
      await cancelled("takeover");
    });
    if (!pam) t.skip("a wrong password asks again", "no polkit helper socket or no user nobody on this host");
    await t.test("a request withdrawn by the program ends", async () => {
      begin("withdrawn");
      await asking("withdrawn");
      polkitd.tell("cancel withdrawn");
      await over("withdrawn");
      await cancelled("withdrawn");
    });
    await t.test("two at once: the later is shown; neither is left hanging", async () => {
      begin("first");
      await asking("first");
      begin("second");
      await asking("second");
      ok(!reply("first"), "the first still waits");
      s.act("polkit", "cancel");
      await cancelled("second");
      await cancelled("first");
      await s.want("idle", (d) => d.polkit.state === "idle");
    });
    await t.test("a password with no request open is refused and goes nowhere", () => ok(s.act("polkit", "submit", { response: STRAY }) === "refused", "refused"));
    await t.test("nobody answers: cancelled when the time is up", async () => {
      s.writeConfig(cfg(2000));
      await sleep(500);
      begin("unanswered");
      await over("timeout");
      await cancelled("unanswered");
    });
    // Last: polkitd must not hang on an agent that died.
    s.writeConfig(cfg(60000));
    await t.test("a crash mid-request fails the program's call instead of hanging it", async () => {
      begin("crash");
      await asking("crash");
      s.kill();
      await eventually("the agent is gone and the call failed", () => polkitd.events().some((e) => e.ev === "vanished") && reply("crash")?.ok === false);
      await s.proc.gone;
    });
  });
}
