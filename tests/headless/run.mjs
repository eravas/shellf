// Picks specs and runs them in parallel, each in its own Sway, D-Bus session and runtime folder,
// so one can't disturb another and a failure says which behaviour broke. See run.sh for usage.
import { spawn, execFileSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync, createWriteStream, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { availableParallelism, tmpdir } from "node:os";
import { pickSpecs } from "./select.mjs";

const HERE = dirname(fileURLToPath(import.meta.url)), REPO = join(HERE, "../..");
const ALL = readdirSync(join(HERE, "specs")).map((f) => f.replace(/\.mjs$/, "")).sort();
const ALONE = ["rest"];   // measures the idle process: nothing else may run beside it
const args = process.argv.slice(2);
const flag = (f) => { const i = args.indexOf(f); if (i >= 0) args.splice(i, 1); return i >= 0; };
const value = (f) => { const i = args.findIndex((a) => a.startsWith(`${f}=`)); return i >= 0 ? args.splice(i, 1)[0].slice(f.length + 1) : null; };
const git = (...a) => execFileSync("git", ["-C", REPO, ...a], { encoding: "utf8" }).split("\n").filter(Boolean);

const OUT = value("--out") ?? mkdtempSync(join(tmpdir(), "shellf-headless-"));
const restyle = value("--restyle") ?? (flag("--restyle") ? String(1 + Math.floor(Math.random() * 9999)) : null);
const jobs = Number(value("--jobs") ?? Math.max(1, Math.min(4, availableParallelism() - 1)));
const last = join(process.env.XDG_CACHE_HOME || join(process.env.HOME, ".cache"), "shellf-tests-failed");
let picked = ALL, why = "everything";
if (flag("--list")) { console.log(ALL.join("\n")); process.exit(0); }
if (flag("--failed")) { picked = existsSync(last) ? readFileSync(last, "utf8").split("\n").filter((n) => ALL.includes(n)) : []; why = "failed last time"; }
else if (flag("--changed")) {
  const files = [...new Set([...git("diff", "--name-only", "HEAD"), ...git("ls-files", "--others", "--exclude-standard")])];
  picked = pickSpecs(files, ALL);
  why = `for ${files.length} changed file(s)`;
}
const unknown = args.filter((a) => !ALL.includes(a));
if (unknown.length) { console.error(`unknown: ${unknown.join(" ")}\nspecs: ${ALL.join(" ")}`); process.exit(2); }
if (args.length) { picked = args; why = "named"; }
if (picked.length === 0) { console.log(`no specs to run (${why})`); process.exit(0); }
console.log(`${picked.length} of ${ALL.length} specs (${why}), ${jobs} at a time${restyle ? `, restyled with seed ${restyle}` : ""}\nartifacts: ${OUT}`);

const running = new Set();
process.on("exit", () => { for (const id of running) reap(id); });
for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(sig, () => process.exit(130));

const TIMEOUT_MS = Number(process.env.SPEC_TIMEOUT_MS ?? 240000);
function runSpec(name) {
  const out = join(OUT, name), runtime = mkdtempSync(join(tmpdir(), "shellf-rt-"));   // short: socket paths are limited to 107 bytes
  mkdirSync(join(out, "xdg-config"), { recursive: true });
  writeFileSync(join(out, "sway.cfg"), `output HEADLESS-1 resolution 1280x720\nexec node ${join(HERE, "worker.mjs")} > ${join(out, "log.txt")} 2>&1\n`);
  const env = Object.assign({}, process.env, {
    REPO, OUT: out, SPEC: name, SPEC_TIMEOUT_MS: String(TIMEOUT_MS), SHELLF_TEST_RUN: `${process.pid}-${name}`,
    XDG_RUNTIME_DIR: runtime, XDG_CONFIG_HOME: join(out, "xdg-config"), XDG_SESSION_TYPE: "wayland", XDG_CURRENT_DESKTOP: "sway", XDG_SESSION_DESKTOP: "sway",
    WLR_BACKENDS: "headless", WLR_LIBINPUT_NO_DEVICES: "1",
    // The real login screen's theme and wallpaper are neither read nor written.
    SHELLF_GREETER_DIR: join(out, "greeter"), SHELLF_GREETER_THEME_FILE: join(out, "greeter/theme"), SHELLF_GREETER_BG: join(out, "greeter/wallpaper.png"),
  }, restyle ? { RESTYLE: restyle } : {});
  for (const k of ["HYPRLAND_INSTANCE_SIGNATURE", "MANGO_INSTANCE_SIGNATURE", "WAYLAND_DISPLAY", "SWAYSOCK", "DISPLAY", "QT_QPA_PLATFORMTHEME"]) delete env[k];
  running.add(env.SHELLF_TEST_RUN);
  return new Promise((resolve) => {
    const p = spawn("dbus-run-session", [`--config-file=${join(HERE, "bus.conf")}`, "--", "timeout", "-k", "5", String(Math.ceil(TIMEOUT_MS / 1000) + 20), "sway", "-c", join(out, "sway.cfg")], { env, stdio: ["ignore", "pipe", "pipe"] });
    const sway = createWriteStream(join(out, "sway.log"));
    p.stdout.pipe(sway); p.stderr.pipe(sway);
    p.on("exit", () => {
      reap(env.SHELLF_TEST_RUN);
      running.delete(env.SHELLF_TEST_RUN);
      try { rmSync(runtime, { recursive: true, force: true }); } catch (e) { console.log(`     left behind: ${runtime} (${e.message})`); }
      let r;
      try { r = JSON.parse(readFileSync(join(out, "results.json"), "utf8")); } catch { r = { results: [], crashed: "the worker left no results (see log.txt, sway.log)" }; }
      const bad = r.results.filter((x) => !x.ok), skipped = r.results.filter((x) => x.skipped);
      const good = !r.crashed && bad.length === 0 && r.results.length > 0;
      console.log(`${good ? "ok  " : "FAIL"} ${name}: ${r.results.length - bad.length}/${r.results.length}${skipped.length ? `, ${skipped.length} skipped` : ""} in ${((r.ms ?? 0) / 1000).toFixed(0)} s`);
      for (const x of bad) console.log(`       ${x.name}\n         ${x.error}`);
      for (const x of skipped) console.log(`       skipped: ${x.name} (${x.skipped})`);
      if (r.crashed) console.log(`       HARNESS ERROR: ${r.crashed}`);
      resolve({ name, good, crashed: !!r.crashed, hung: !!r.hung, checks: r.results.length, failed: bad.length, ms: r.ms ?? 0 });
    });
  });
}
// Whatever this spec started and didn't end (a crash, a hang): found by its own marker only.
function reap(id) {
  for (const pid of readdirSync("/proc").filter((x) => /^\d+$/.test(x) && Number(x) !== process.pid)) {
    try { if (readFileSync(`/proc/${pid}/environ`, "utf8").split("\0").includes(`SHELLF_TEST_RUN=${id}`)) process.kill(Number(pid), "SIGKILL"); } catch { /* not ours, or gone */ }
  }
}

const t0 = Date.now(), done = [];
const queue = picked.filter((n) => !ALONE.includes(n));
await Promise.all(Array.from({ length: jobs }, async () => { while (queue.length) done.push(await runSpec(queue.shift())); }));
for (const n of picked.filter((x) => ALONE.includes(x))) done.push(await runSpec(n));

const bad = done.filter((d) => !d.good);
try { mkdirSync(dirname(last), { recursive: true }); writeFileSync(last, bad.map((d) => d.name).join("\n")); } catch { /* only for --failed */ }
writeFileSync(join(OUT, "summary.json"), JSON.stringify(done, null, 1));
console.log(`\n${done.reduce((n, d) => n + d.checks - d.failed, 0)}/${done.reduce((n, d) => n + d.checks, 0)} checks passed in ${((Date.now() - t0) / 1000).toFixed(0)} s${bad.length ? `; failed: ${bad.map((d) => d.name).join(" ")} (again: tests/headless/run.sh --failed)` : ""}`);
process.exitCode = done.some((d) => d.crashed) ? 2 : done.some((d) => d.hung) ? 124 : bad.length ? 1 : 0;
