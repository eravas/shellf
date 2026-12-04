// Runs inside measure.sh's headless Sway: one instance at a time, rounds alternating.
import { spawn, execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync, appendFileSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const { REPO, OUT, SKIN } = process.env;
const SCENARIO = process.env.SCENARIO || "idle";
const EXTRA = Object.fromEntries((process.env.EXTRA || "").trim().split(/\s+/).filter(Boolean).map((kv) => [kv.split("=")[0], kv.split("=").slice(1).join("=")]));
const ROUNDS = Number(process.env.ROUNDS), SETTLE = Number(process.env.SETTLE);
const specs = process.env.SPECS.trim().split(/\s+/).map((s) => { const [label, sha] = s.split("="); return { label, sha }; });
const QS = execFileSync("sh", ["-c", "command -v qs"]).toString().trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CSV = join(OUT, "memory.csv");
const FIELDS = ["label", "commit", "skin", "round", "rss", "rssAnon", "rssFile", "rssShmem", "pss", "pssAnon", "pssFile", "pssShmem", "uss", "sharers"];
writeFileSync(CSV, FIELDS.join(",") + "\n");

function kb(text, key) {
  const m = text.match(new RegExp(`^${key}:\\s+(\\d+) kB`, "m"));
  return m ? Number(m[1]) : NaN;
}
function sharers() {
  let n = 0;
  for (const p of readdirSync("/proc")) {
    if (!/^\d+$/.test(p)) continue;
    try { if (readFileSync(`/proc/${p}/maps`, "utf8").includes("libQt6Quick.so")) n++; } catch { /* gone or not ours */ }
  }
  return n;
}
function sample(pid) {
  const st = readFileSync(`/proc/${pid}/status`, "utf8"), sm = readFileSync(`/proc/${pid}/smaps_rollup`, "utf8");
  return {
    rss: kb(st, "VmRSS"), rssAnon: kb(st, "RssAnon"), rssFile: kb(st, "RssFile"), rssShmem: kb(st, "RssShmem"),
    pss: kb(sm, "Pss"), pssAnon: kb(sm, "Pss_Anon"), pssFile: kb(sm, "Pss_File"), pssShmem: kb(sm, "Pss_Shmem"),
    uss: kb(sm, "Private_Clean") + kb(sm, "Private_Dirty"), sharers: sharers(),
  };
}

async function one(spec, round) {
  const tree = join(OUT, "trees", spec.sha), dir = join(OUT, `run-${spec.label}-${round}`);
  mkdirSync(dir, { recursive: true });
  const cfg = { bar: { edge: "left" } };
  if (SKIN) cfg.appearance = { skin: SKIN };
  writeFileSync(join(dir, "config.json"), JSON.stringify(cfg));
  const env = Object.assign({}, process.env, {
    SHELLF_CONFIG: join(dir, "config.json"), SHELLF_STUB_DIR: dir, SHELLF_STATE_DIR: join(dir, "state"),
    SHELLF_RUNTIME_DIR: join(dir, "run"), SHELLF_STORAGE_BUS: "unix:path=/nonexistent/shellf-memory-no-udisks",
    SHELLF_SKIN_DIRS: join(tree, "tests/skins"), PIPEWIRE_REMOTE: join(dir, "no-pipewire"),
    SHELLF_DRY_RUN: "1", SHELLF_POLKIT: "off", SHELLF_NOTIFICATIONS: "off",
    PATH: `${join(REPO, "tests/headless/stubs")}:${join(REPO, "tests/headless/stubs-handoff")}:${process.env.PATH}`,
  }, EXTRA, SCENARIO === "expansion" ? { SHELLF_FRAME_METER: "1" } : {});
  const p = spawn(QS, ["-p", tree], { env, stdio: ["ignore", "pipe", "pipe"] });
  let log = "";
  p.stdout.on("data", (d) => { log += d; });
  p.stderr.on("data", (d) => { log += d; });
  const exited = new Promise((r) => p.on("exit", r));
  const ipc = (...a) => execFileSync("qs", ["ipc", "--pid", String(p.pid), "call", "shellf", ...a], { timeout: 5000 }).toString();
  let up = false;
  for (let i = 0; i < 600 && !up; i++) { try { ipc("dump"); up = true; } catch { await sleep(100); } }
  if (!up) { p.kill("SIGKILL"); writeFileSync(join(dir, "qs.log"), log); throw new Error(`${spec.label}: no IPC answer in 60 s`); }
  await sleep(SETTLE * 1000);
  if (SCENARIO !== "idle") await scenarios[SCENARIO](p.pid, ipc, spec, round);
  const s = sample(p.pid);
  try { ipc("quit"); } catch { /* killed below */ }
  if (await Promise.race([exited.then(() => true), sleep(5000).then(() => false)]) === false) { p.kill("SIGKILL"); await exited; }
  writeFileSync(join(dir, "qs.log"), log);
  const row = { label: spec.label, commit: spec.sha, skin: SKIN || "default", round, ...s };
  appendFileSync(CSV, FIELDS.map((f) => row[f]).join(",") + "\n");
  console.log(`${spec.label} ${spec.sha} r${round}: RSS ${(s.rss / 1024).toFixed(1)} PSS ${(s.pss / 1024).toFixed(1)} USS ${(s.uss / 1024).toFixed(1)} (anon ${(s.pssAnon / 1024).toFixed(1)}, file ${(s.pssFile / 1024).toFixed(1)}, shmem ${(s.pssShmem / 1024).toFixed(1)}) sharers ${s.sharers}`);
  return row;
}

// Scenarios other than idle: they log their own lines (and a CSV each); the idle sample is
// still taken after them.
const MBs = (x) => (x / 1024).toFixed(1);
const line = (k, s) => `${k}: USS ${MBs(s.uss)} RSS ${MBs(s.rss)} PSS ${MBs(s.pss)} anon ${MBs(s.rssAnon)}`;
const scenarios = {
  async launcher(pid, ipc, spec, round) {
    const out = [];
    const take = (k) => { const s = sample(pid); out.push({ opens: k, ...s }); console.log(`${spec.label} r${round} launcher after ${k} opens ${line("", s)}`); };
    take(0);
    for (let i = 1; i <= 40; i++) {
      ipc("launcher"); await sleep(600); ipc("launcher"); await sleep(400);
      if ([1, 10, 20, 40].includes(i)) { await sleep(5000); take(i); }
    }
    appendFileSync(join(OUT, "launcher.csv"), out.map((o) => [spec.label, round, o.opens, o.uss, o.rss, o.pss, o.rssAnon].join(",")).join("\n") + "\n");
  },
  async expansion(pid, ipc, spec, round) {
    const dump = () => JSON.parse(ipc("dump"));
    const mods = (dump().regions[0]?.regions ?? []).filter((r) => !r.hidden && r.height > 0).map((r) => r.name);
    for (const m of mods) {
      const before = sample(pid);
      const t0 = Date.now();
      ipc("popover", m, "");
      let d = null;
      for (let i = 0; i < 40; i++) { await sleep(100); d = dump(); if (d.popovers[0]?.phase === "open") break; }
      const opened = d?.popovers[0]?.phase === "open";
      // The lift's frames (the bar's window), from FrameMeter's recent list: the largest gap.
      const ft = (d?.frameTimes ?? []).filter(([n, t]) => n === "bar" && t >= t0).map(([, t]) => t);
      const gaps = ft.slice(1).map((t, i) => t - ft[i]);
      await sleep(3000);
      const during = sample(pid);
      ipc("popover", m, "");
      await sleep(10000);
      const after = sample(pid);
      const row = [spec.label, round, m, opened, before.uss, during.uss, after.uss, before.rss, during.rss, after.rss, ft.length, Math.max(0, ...gaps)];
      appendFileSync(join(OUT, "expansion.csv"), row.join(",") + "\n");
      console.log(`${spec.label} r${round} ${m}: opened ${opened}; USS ${MBs(before.uss)} → ${MBs(during.uss)} → ${MBs(after.uss)} (open +${MBs(during.uss - before.uss)}, kept ${MBs(after.uss - before.uss)}); RSS ${MBs(before.rss)} → ${MBs(during.rss)} → ${MBs(after.rss)}; lift frames ${ft.length}, largest gap ${Math.max(0, ...gaps)} ms`);
    }
    // Ten open/close cycles of the first module: a wide buffer kept per cycle would add about
    // width × height × 4 bytes each time.
    const m = mods[0];
    const c0 = sample(pid);
    for (let i = 1; i <= 10; i++) {
      ipc("popover", m, ""); await sleep(1200); ipc("popover", m, ""); await sleep(1200);
      if (i === 1 || i === 10) { await sleep(8000); const c = sample(pid); console.log(`${spec.label} r${round} ${m} after ${i} cycles: USS ${MBs(c0.uss)} → ${MBs(c.uss)} (${MBs(c.uss - c0.uss)}), RSS ${MBs(c0.rss)} → ${MBs(c.rss)}`); }
    }
  },
};

const rows = [];
try {
  for (let r = 1; r <= ROUNDS; r++) for (const s of specs) rows.push(await one(s, r));
} catch (e) { console.log(`harness error: ${e.message}`); process.exit(2); }

const MB = (x) => (x / 1024).toFixed(1);
console.log("\nlabel  n  PSS mean [min–max]  RSS mean [min–max]  USS mean [min–max]  (MB)");
for (const { label } of specs) {
  const mine = rows.filter((x) => x.label === label);
  const f = (k) => { const v = mine.map((x) => x[k]); return `${MB(v.reduce((a, b) => a + b, 0) / v.length)} [${MB(Math.min(...v))}–${MB(Math.max(...v))}]`; };
  console.log(`${label}  ${mine.length}  ${f("pss")}  ${f("rss")}  ${f("uss")}`);
}
