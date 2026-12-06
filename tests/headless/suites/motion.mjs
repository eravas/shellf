// Headless suite: motion.mjs
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { state, log, sleep, sh, swaymsg, check, Shell, waitFor, ipc, count, fake, fakeEv, lockFixture, popInfo, SKINCFG } from "../lib/harness.mjs";

const KNOWN_UDISKS_REDRAW = 1;   // repaints
// Repaints, not frames: each repaint here shows up as two frameSwapped in the same
// millisecond (the clock's minute repaint too). Frames of one window within 30 ms are one
// repaint. FrameMeter keeps the last 64 frame times; past that the frame count stands in.
function repaints(dumpNow, framesInWindow, t0, t1) {
  if (framesInWindow > 60) return framesInWindow;
  const ts = (dumpNow.frameTimes ?? []).filter(([, t]) => t >= t0 && t <= t1);
  const last = {};
  let n = 0;
  for (const [w, t] of ts) { if (last[w] === undefined || t - last[w] > 30) n++; last[w] = t; }
  return n;
}
const ctxSwitches = (pid) => {
  const m = {};
  for (const t of readdirSync(`/proc/${pid}/task`)) {
    try { m[t] = Number(/voluntary_ctxt_switches:\s*(\d+)/.exec(readFileSync(`/proc/${pid}/task/${t}/status`, "utf8"))[1]); } catch { /* gone */ }
  }
  return m;
};
async function windowMs(pid, ms) {
  const a = ctxSwitches(pid);
  await sleep(ms);
  const b = ctxSwitches(pid);
  return Object.keys(b).reduce((n, t) => n + b[t] - (a[t] ?? 0), 0);
}
// Calibrated for 10 s windows on shipped modes (debug, plain, brut) and 5 s probes on the
// negative-control stubs: a runaway 60 fps animation causes ~3,600+ context switches in 5 s
// (~7,300+ in 10 s), >30× the 200 cap, and a 1 Hz timer renders 5 frames in 5 s.
const MOTION_TOLERANCE = Number(process.env.MOTION_TOLERANCE ?? 200);
const MOTION_IDLE_CAP = Number(process.env.MOTION_IDLE_CAP ?? 200);

export async function frameEqualUpdate() {
  for (const withStick of [false, true]) for (const look of (process.env.FRAME_LOOKS ?? "skin,debug").split(",")) {
    // Second pass (Stage 10d): a stick shown on the bar, so the storage view's cells are there.
    if (withStick) fake("add sdq stick KEEP");
    // No host system bus (Stage 10e, as motionPolicy): the real battery and Wi-Fi change and
    // repaint on their own (seen: 3 repaints in the 4.5 s control); storage is the fake
    // UDisks2 on its own bus (SHELLF_STORAGE_BUS), unaffected.
    const s = new Shell(`frames-equal-${look}`, SKINCFG("plain", { presentation: { default: look } }), { HYPRLAND_INSTANCE_SIGNATURE: undefined, SHELLF_FRAME_METER: "1", DBUS_SYSTEM_BUS_ADDRESS: "unix:path=/nonexistent/shellf-frames-bus" });
    await s.until((d) => d.storage.state !== "loading" && d.volume.state === "ok" && d.battery.state !== "loading" && d.network.state !== "loading" && d.wallpaper.state === "unavailable" && (!withStick || (d.storage.detail.volumes ?? []).length === 1), 15000);
    await sleep(4000);
    const bar = () => (s.dump().frames ?? {}).bar ?? 0;
    // Control: the same wait with nothing changed.
    const c0 = bar();
    await sleep(4500);
    log(`     frames ${look}: control (nothing changed, 4.5 s): ${bar() - c0} bar frames`);
    const f0 = bar(), t0 = Date.now();
    const total = () => Object.values(s.dump().frames ?? {}).reduce((a, b) => a + b, 0);
    const all0 = total();
    const before = s.dump().storage;
    fake("add sdz ignored IGNORED");
    await waitFor(() => fakeEv().some((e) => e.ev === "added" && e.name === "sdz"), 2000);
    await sleep(2500);   // the monitor line, the read, the re-derive
    const after = s.dump().storage;
    const t1 = Date.now();
    const df = repaints(s.dump(), total() - all0, t0, t1);
    const changed = Object.keys(after.detail).filter((k) => JSON.stringify(after.detail[k]) !== JSON.stringify(before.detail[k]));
    log(`     frames ${look}: storage fields that changed: ${changed.join(", ") || "none"}; state ${before.state}→${after.state}; actions equal ${JSON.stringify(after.actions) === JSON.stringify(before.actions)}`);
    log(`     frame times: ${JSON.stringify((s.dump().frameTimes ?? []).filter(([, t]) => t >= t0).map(([n, t]) => [n, t - t0]))}`);
    const minute = Math.floor(Date.now() / 60000) !== Math.floor(t0 / 60000);
    check(`frames ${look}${withStick ? " (a stick shown)" : ""}: storage re-derived with the same visible content (repaints ${df}; known exemption: ≤ ${KNOWN_UDISKS_REDRAW}${minute ? ", +1 minute boundary" : ""})`,
      JSON.stringify(after.detail) === JSON.stringify(before.detail) && df <= KNOWN_UDISKS_REDRAW + (minute ? 1 : 0)
      && (!withStick || (after.detail.volumes ?? []).length === 1), `${df} repaints, ${(after.detail.volumes ?? []).length} volumes`);
    fake("remove sdz");
    if (withStick) fake("remove sdq");
    await s.quit();
  }
}

export async function motionPolicy() {
  const fx = lockFixture();
  const env = { HYPRLAND_INSTANCE_SIGNATURE: undefined, SHELLF_LOCK_PAM_DIR: fx.pam, SHELLF_LOCK_PAM_SERVICE: "shellf-test",
    SHELLF_FAILLOCK_DIR: fx.tally, SHELLF_FAILLOCK_CONF: fx.conf, SHELLF_RUNTIME_DIR: fx.run };
  const skins = (process.env.MOTION_SKINS ?? "debug,plain,brut,scene-stub-animating,scene-stub-ticking").split(",");
  const FRAME_SLACK = Number(process.env.FRAME_SLACK ?? 1);
  const framesBy = (s) => s.dump().frames ?? {};
  const frames = (s) => Object.values(framesBy(s)).reduce((a, b) => a + b, 0);
  const measure = async (s, durMs) => {
    const t0 = Date.now(), b0 = framesBy(s), f0 = frames(s);
    const cs = await windowMs(s.proc.pid, durMs);
    const t1 = Date.now(), b1 = framesBy(s), f1 = frames(s);
    const by = Object.keys(b1).filter((k) => b1[k] !== (b0[k] ?? 0)).map((k) => `${k} ${b1[k] - (b0[k] ?? 0)}`).join(", ");
    const rp = repaints(s.dump(), f1 - f0, t0, t1);
    const d = s.dump();
    const windows = d.screens.length + (d.backgrounds ?? 0);
    const boundaries = Math.floor(t1 / 60000) - Math.floor(t0 / 60000);
    return { cs, frames: rp, rawFrames: f1 - f0, allowed: boundaries * windows + FRAME_SLACK, by };
  };
  for (const name of skins) {
    const animating = name === "scene-stub-animating", ticking = name === "scene-stub-ticking";
    const durMs = animating || ticking ? 5000 : 10000;
    const cfg = name === "debug" ? SKINCFG("plain", { presentation: { default: "debug" } }) : SKINCFG(name, { lock: { transitionMaxMs: 1000 } });
    const s = new Shell(`motion-${name}`, cfg, Object.assign({ SHELLF_FRAME_METER: "1", DBUS_SYSTEM_BUS_ADDRESS: "unix:path=/nonexistent/shellf-motion-bus" }, env));
    let r = await s.until((d) => d.lock.state === "unlocked" && d.volume.state === "ok" && d.network.state !== "loading" && d.battery.state !== "loading" && (ticking || animating || d.wallpaper.state === "unavailable") && d.skin.active === (name === "debug" ? "plain" : name), 15000);
    if (!check(`motion ${name}: starts`, r.ms !== null)) { await s.quit(); continue; }
    sh("swaymsg", ["workspace", "1"]);
    await sleep(2000);
    const m0 = await measure(s, durMs);
    const idle = m0.cs;
    if (ticking) {
      check(`frames: the frame check catches a 1 s timer bound to something visible (frames ${m0.frames} > ${m0.allowed}) that the context-switch bound lets through (${idle})`,
        m0.frames > m0.allowed && m0.frames >= 4 && idle <= MOTION_IDLE_CAP);
      await s.quit();
      continue;
    }
    if (animating) {
      sh("swaymsg", ["workspace", "2"]); await sleep(400); sh("swaymsg", ["workspace", "1"]); await sleep(400);
      const m1 = await measure(s, durMs);
      check(`motion: the method catches a skin whose transition never stops (${m1.cs} vs idle ${idle})`,
        idle <= MOTION_IDLE_CAP && m1.cs > 8 * MOTION_TOLERANCE);
      await s.quit();
      continue;
    }
    // Every transition once on the shipped presentations.
    sh("swaymsg", ["workspace", "2"]); await sleep(500); sh("swaymsg", ["workspace", "1"]); await sleep(500);
    ipc(s, "bar", "toggle"); await sleep(500); ipc(s, "bar", "toggle"); await sleep(500);
    ipc(s, "popover", "battery", "HEADLESS-1"); await sleep(600);
    if (name === "brut") check("motion: brut's battery opened in the bar (expanded, then closed below)", popInfo(s.dump()).mode === "inBar" && popInfo(s.dump()).phase === "open");
    ipc(s, "popover", "battery", "HEADLESS-1"); await sleep(400);
    ipc(s, "lock");
    await s.until((d) => d.lock.state === "locked", 4000);
    await sleep(400);
    sh("wtype", ["-s", "300", "test-pass", "-k", "Return"]);
    r = await s.until((d) => d.lock.state === "unlocked" && !d.lockView.locked, 5000);
    await sleep(2000);
    const tAfter = Date.now();
    const m1 = await measure(s, durMs);
    if (process.env.FRAME_DEBUG) log(`     frame times after transitions: ${JSON.stringify(s.dump().frameTimes.filter(([, t]) => t >= tAfter - 6000).map(([n, t]) => [n, t - tAfter]))}`);
    const after = m1.cs;
    const pass = idle <= MOTION_IDLE_CAP && after <= idle + MOTION_TOLERANCE;
    const framesOk = m0.frames <= m0.allowed && m1.frames <= m1.allowed;
    log(`     motion ${name}: idle ${idle}, after transitions ${after} (tolerance +${MOTION_TOLERANCE}); repaints idle ${m0.frames}/${m0.allowed} [frames: ${m0.by}], after ${m1.frames}/${m1.allowed} [frames: ${m1.by}]`);
    check(`frames ${name}: nothing rendered at rest (idle ${m0.frames}, after ${m1.frames}; allowed ${m0.allowed}/${m1.allowed})`, framesOk);
    check(`motion ${name}: quiet at idle (≤ ${MOTION_IDLE_CAP}) and back to it after every transition (${after} vs idle ${idle}, +${MOTION_TOLERANCE})`, r.ms !== null && pass);
    await s.quit();
  }
}
