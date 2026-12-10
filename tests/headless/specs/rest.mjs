// Nothing runs at rest: no frames and no busy process, before and after everything that moves has
// moved. Runs alone (run.mjs), because it measures.
import { readFileSync, readdirSync } from "node:fs";
import { ok, sleep, swaymsg, world, eventually, log } from "../lib/spec.mjs";
import { panel } from "../lib/shell.mjs";

const WINDOW_MS = 8000;
const WAKEUPS = Number(process.env.REST_WAKEUPS ?? 200);   // a 60 fps animation makes ~6000 in 8 s
const wakeups = (pid) => readdirSync(`/proc/${pid}/task`).reduce((n, id) => {
  try { return n + Number(/^voluntary_ctxt_switches:\s*(\d+)/m.exec(readFileSync(`/proc/${pid}/task/${id}/status`, "utf8"))[1]); } catch { return n; }
}, 0);
// Repaints between two moments: frames of one window within 30 ms are one repaint.
function repaints(d, from, to) {
  const last = {};
  let n = 0;
  for (const [w, at] of d.frameTimes.filter(([, at]) => at >= from && at <= to)) { if (last[w] === undefined || at - last[w] > 30) n++; last[w] = at; }
  return n;
}
const minutes = (from, to) => Math.floor(to / 60000) - Math.floor(from / 60000);   // the clock's own repaint

export default async function (t) {
  await t.shell("rest", { env: { SHELLF_FRAME_METER: "1" }, notifications: true }, async (s) => {
    const quiet = async (what) => {
      await sleep(2500);
      const from = Date.now(), w0 = wakeups(s.proc.pid);
      await sleep(WINDOW_MS);
      const woke = wakeups(s.proc.pid) - w0, to = Date.now(), n = repaints(s.dump(), from, to);
      log(`     ${what}: ${n} repaints, ${woke} wakeups in ${WINDOW_MS / 1000} s`);
      ok(n <= minutes(from, to) + 1, `${what}: no repaints`, n);
      ok(woke <= WAKEUPS, `${what}: the process sleeps`, woke);
    };
    await t.test("idle", () => quiet("idle"));
    await t.test("after the workspace, compact mode, a panel, a gauge and the flash have all moved", async () => {
      swaymsg("workspace", "2"); await sleep(300); swaymsg("workspace", "1");
      s.ipc("bar", "toggle"); await sleep(400); s.ipc("bar", "toggle");
      await s.open("battery"); await s.reset();
      s.ipc("key", "volume", "up");
      s.ipc("invokeFlash");
      await sleep(3000);
      await quiet("after");
    });
    await t.test("with a panel open", async () => {
      await s.open("battery");
      await quiet("panel open");
      ok(panel(s.dump()).component === "battery", "still open");
    });
    await t.test("news that changes nothing on the screen repaints nothing", async () => {
      await sleep(2000);
      const from = Date.now();
      world.fakes.udisks.tell("add sdz ignored IGNORED");
      await eventually("the service announced it", () => world.fakes.udisks.events().some((e) => e.ev === "added" && e.name === "sdz"));
      await sleep(2000);
      const to = Date.now(), n = repaints(s.dump(), from, to);
      ok(n <= minutes(from, to) + 1, "at most the one known repaint", n);
    });
    await t.test("the clock turns with the minute: once, not early, not late", async () => {
      const left = 60000 - (Date.now() % 60000);
      const was = s.dump().clock.label;
      await sleep(Math.max(0, left - 700));
      const early = Date.now() % 60000 > 30000 ? s.dump().clock.label : was;
      ok(early === was, "not before the minute", early);
      await s.want("within 1.5 s of it", (d) => d.clock.label !== was, 2300);
    });
  });
}
