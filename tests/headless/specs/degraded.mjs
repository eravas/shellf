// Missing programs, buses and variables: each is named where it matters, nothing is blank, nothing
// is started some other way.
import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { REPO, OUT, ok, same, sh, eventually } from "../lib/spec.mjs";
import { stubPath } from "../lib/shell.mjs";

const handoffs = join(REPO, "tests/headless/stubs-handoff");
function only(name, ...programs) {   // a PATH with just these
  const dir = join(OUT, name);
  mkdirSync(dir, { recursive: true });
  for (const p of programs) symlinkSync(p.startsWith("/") ? p : sh("sh", ["-c", `command -v ${p}`]).trim(), join(dir, p.split("/").at(-1)));
  return dir;
}
const button = (c, id) => c.actions.find((a) => a.id === id);

export default async function (t) {
  await t.shell("no-programs", { path: only("bare", "sh", "busctl") }, async (s) => {
    await t.test("each missing program is named by the component that needs it", () => {
      const d = s.dump();
      ok(d.brightness.state === "unavailable" && /brightnessctl is not installed/.test(d.brightness.detail.error) && d.brightness.detail.live === false, "brightnessctl", d.brightness.detail);
      ok(d.volume.state === "error" && /wpctl.*not installed/.test(d.volume.detail.error), "wpctl", d.volume.detail.error);
      ok(d.storage.state === "unavailable" && /gdbus is not installed/.test(d.storage.detail.error), "gdbus", d.storage.detail.error);
      for (const [c, id, why] of [["volume", "openMixer", /pavucontrol-qt is not installed/], ["network", "nmtui", /no terminal/]]) {
        ok(button(d[c], id)?.enabled === false && why.test(button(d[c], id).reason), `${c} ${id} is disabled with the reason`, button(d[c], id));
      }
    });
  });
  await t.shell("no-systemd-run", { path: only("no-run", "sh", "busctl", join(handoffs, "pavucontrol-qt")), expect: [/shellf launch: systemd-run: not installed/] }, async (s) => {
    await t.test("without systemd-run a launch fails out loud, and not into the shell's own cgroup", async () => {
      ok(s.act("volume", "openMixer") === "ok", "accepted");
      await s.want("says so", (d) => /systemd-run: not installed/.test(d.volume.detail.lastError));
      ok(!/^pavucontrol-qt/m.test(s.calls()), "nothing was launched");
    });
  });
  await t.shell("no-session-bus", { env: { DBUS_SESSION_BUS_ADDRESS: "unix:path=/nonexistent" }, expect: [/./] }, async (s) => {
    await t.test("no session bus: the tray names the watcher it can't reach; the bar works", () => {
      const d = s.dump();
      ok(d.tray.state === "error" && /StatusNotifierWatcher/.test(d.tray.detail.error), "tray", d.tray.detail.error);
      ok(d.volume.state === "ok" && d.clock.state === "ok", "the rest", [d.volume.state, d.clock.state]);
    });
  });
  const dead = { DBUS_SYSTEM_BUS_ADDRESS: "unix:path=/nonexistent" };
  await t.shell("no-system-bus", { env: dead, expect: [/./] }, async (s) => {
    await t.test("no system bus: battery, network and storage say what is wrong", () => {
      const d = s.dump();
      for (const k of ["battery", "network", "storage"]) ok(["error", "unavailable"].includes(d[k].state) && d[k].detail.error !== "" && d[k].label !== "", k, d[k]);
    });
  });

  const late = { XDG_SESSION_TYPE: undefined };
  await t.shell("variable-missing", { env: late, expect: [/shellf session: XDG_SESSION_TYPE is not set/] }, async (s) => {
    await t.test("a missing session variable is one notice that names it, logged once", async () => {
      await eventually("the warning, after the bounded re-reads", () => /shellf session: XDG_SESSION_TYPE is not set/.test(s.log), 20000);
      const { state, detail } = s.dump().config;
      same([state, detail.notices.map((n) => n.key), (s.log.match(/shellf session: XDG_SESSION_TYPE is not set/g) ?? []).length], ["degraded", ["session"], 1], "state, notices, log lines");
    });
  });
  const bin = join(OUT, "late-variable");
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, "busctl"), '#!/bin/sh\ncase "$*" in *"systemd1.Manager Environment"*) echo \'as 1 "XDG_SESSION_TYPE=wayland"\'; exit 0 ;; esac\nexec /usr/bin/busctl "$@"\n', { mode: 0o755 });
  await t.shell("variable-late", { env: late, path: stubPath(bin) }, async (s) => {
    await t.test("one that reaches the user manager later is picked up, with no notice", async () => {
      await s.want("no notice", (d) => !(d.config.detail.notices ?? []).some((n) => n.key === "session"));
      await eventually("logged", () => /XDG_SESSION_TYPE arrived in the user manager/.test(s.log));
    });
  });
}
