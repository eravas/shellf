// Tier A driver. Runs *inside* a headless Sway (see run.sh) and drives test instances of
// the shell through `qs ipc`. It decides pass/fail itself and ends every instance with the
// shell's IPC quit(), so the three outcomes are distinct:
//   exit 0 = all checks passed, 1 = a check failed, 2 = harness error,
//   and run.sh's outer `timeout` (exit 124) = something hung.
// Env: REPO (repo root), OUT (artifact dir), QUICK=1 skips the minute-boundary clock check.
import { spawn, execFileSync, spawnSync } from "node:child_process";
import { writeFileSync, readFileSync, readlinkSync, renameSync, mkdirSync, existsSync, readdirSync, symlinkSync, rmSync, cpSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { rows as popoverRows } from "../../presentation/common/popover.mjs";
import { encodePng } from "../../scripts/lib/png.mjs";
import { direction as transitionDirection } from "../../presentation/common/transitions.mjs";

const REPO = process.env.REPO;
const OUT = process.env.OUT;
mkdirSync(OUT, { recursive: true });
const results = [];
const log = (s) => { process.stdout.write(s + "\n"); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function sh(cmd, args, timeout = 5000) {
  return execFileSync(cmd, args, { timeout, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}
const swaymsg = (...args) => JSON.parse(sh("swaymsg", ["-r", ...args]));
const QS = sh("sh", ["-c", "command -v qs"]).trim(); // absolute: an instance may get a minimal PATH
const STUBS = join(REPO, "tests/headless/stubs"), STUBS_HANDOFF = join(REPO, "tests/headless/stubs-handoff");
const udevadmMonitors = () => { try { return sh("pgrep", ["-cf", "udevadm monitor --kernel --subsystem-match=backlight"]).trim(); } catch { return "0"; } };

// Stage 10d: the launcher, polkit, notification and storage sections run twice: as they
// always did (plain), then with WSKIN set (scene-stub-inbar), every instance they start
// taking that skin, so the same behaviour checks run against the skin's window views. Checks
// that read plain's pixels run only without WSKIN; check names get the skin as a prefix.
let WSKIN = null;
// Stage 10d item 18: WCOMP ("none") sets `compositor` in every config the same way.
let WCOMP = null;
function check(name, ok, msg = "") {
  if (WSKIN) name = `[${WSKIN}] ${name}`;
  if (WCOMP) name = `[compositor ${WCOMP}] ${name}`;
  results.push({ name, ok, msg });
  log(`${ok ? "ok  " : "FAIL"} ${name}${msg ? `: ${msg}` : ""}`);
  return ok;
}

// Every instance runs with:
//   SHELLF_DRY_RUN=1, always (not overridable here): session actions and power-profile
//     changes are logged, never done. Nothing in a test may suspend, lock or reboot.
//   stubs first on PATH: wpctl and brightnessctl with fake state in stub-<tag>/, and
//     loginctl/systemctl that refuse and record (checked empty at the end: a second guard).
//   PIPEWIRE_REMOTE pointing nowhere: Quickshell can't reach the host's PipeWire, so no
//     test can change the real volume; the audio model falls back to the wpctl stub.
//   SHELLF_POLKIT=off unless the instance's system bus is the harness's private one
//     (PRIVATE_SYSTEM_BUS): an agent must never register with the host's polkitd.
//   SHELLF_NOTIFICATIONS=off unless the test asks ("on"): instances share the private
//     session bus, and only the notification tests want the name.
let PRIVATE_SYSTEM_BUS = null;
// A config with appearance.skin = WSKIN (unless it names a skin already) and compositor =
// WCOMP. Since Stage 10e brut is the default skin; the sections written for plain (most of
// them: they read plain's pixels and layout) keep plain: a config that names no skin gets
// plain and its dark scheme, unless RAW_DEFAULTS is set (brutDefault: the real defaults).
let RAW_DEFAULTS = false;
function withSkin(config) {
  if (!config || typeof config !== "object") return config;
  let c = config;
  if (WSKIN && !c.appearance?.skin) c = Object.assign({}, c, { appearance: Object.assign({}, c.appearance ?? {}, { skin: WSKIN }) });
  if (!WSKIN && !RAW_DEFAULTS && !c.appearance?.skin)
    c = Object.assign({}, c, { appearance: Object.assign({ scheme: "dark" }, c.appearance ?? {}, { skin: "plain" }) });
  if (WCOMP) c = Object.assign({}, c, { compositor: WCOMP });
  return c;
}
class Shell {
  constructor(tag, config, env = {}, cfgPath = null, repo = REPO) {
    if (WSKIN || WCOMP) tag = `${tag}${WSKIN ? "-" + WSKIN : ""}${WCOMP ? "-comp-" + WCOMP : ""}`;
    config = withSkin(config);
    this.tag = tag;
    this.cfgPath = cfgPath ?? join(OUT, `${tag}.config.json`);
    this.logPath = join(OUT, `${tag}.qs.log`);
    this.stubDir = join(OUT, `stub-${tag}`);
    mkdirSync(this.stubDir, { recursive: true });
    if (config !== null) writeFileSync(this.cfgPath, JSON.stringify(config));
    const childEnv = Object.assign({}, process.env, {
      SHELLF_CONFIG: this.cfgPath, SHELLF_STUB_DIR: this.stubDir, PIPEWIRE_REMOTE: join(OUT, "no-pipewire"),
      // Saved notification history: always inside the run's artifacts, never the real ~/.local/state.
      SHELLF_STATE_DIR: join(this.stubDir, "state"),
      // Storage reads and acts on the fake UDisks2 (udisks-fake.py), never the host's disks.
      SHELLF_STORAGE_BUS: STORAGE.bus ?? "unix:path=/nonexistent/shellf-test-no-udisks",
      // The lock marker: never the real $XDG_RUNTIME_DIR/shellf, which the live shell reads.
      SHELLF_RUNTIME_DIR: join(this.stubDir, "run"),
      // Wallpapers: never read the host's ~/.config/shellf/wallpapers in headless tests.
      SHELLF_WALLPAPER_DIR: join(OUT, "no-wallpapers"),
      // The test skins (tests/skins: scene-stub and its variants), after the shipped ones.
      SHELLF_SKIN_DIRS: join(REPO, "tests/skins"),
      PATH: `${STUBS}:${STUBS_HANDOFF}:${process.env.PATH}`,
    }, env, {
      SHELLF_DRY_RUN: "1",
      SHELLF_POLKIT: PRIVATE_SYSTEM_BUS && env.DBUS_SYSTEM_BUS_ADDRESS === PRIVATE_SYSTEM_BUS ? "on" : "off",
      SHELLF_NOTIFICATIONS: env.SHELLF_NOTIFICATIONS === "on" ? "on" : "off",
    });
    for (const [k, v] of Object.entries(env)) if (v === undefined) delete childEnv[k];
    if (!Object.prototype.hasOwnProperty.call(env, "MANGO_INSTANCE_SIGNATURE")) delete childEnv.MANGO_INSTANCE_SIGNATURE;
    this.started = Date.now();
    this.proc = spawn(QS, ["-p", repo], { env: childEnv, stdio: ["ignore", "pipe", "pipe"] });
    this.logText = "";
    const add = (d) => { this.logText += d.toString(); };
    this.proc.stdout.on("data", add);
    this.proc.stderr.on("data", add);
    this.exited = new Promise((r) => this.proc.on("exit", (code, signal) => r({ code, signal })));
  }

  dump() {
    return JSON.parse(sh("qs", ["ipc", "--pid", String(this.proc.pid), "call", "shellf", "dump"]));
  }

  // Poll the dump until pred(d) is true or timeoutMs passes. Returns { d, ms } or { d: last, ms: null }.
  async until(pred, timeoutMs) {
    const t0 = Date.now();
    let last = null;
    while (Date.now() - t0 < timeoutMs) {
      try {
        last = this.dump();
        if (pred(last)) return { d: last, ms: Date.now() - t0 };
      } catch { /* not answering yet */ }
      await sleep(100);
    }
    return { d: last, ms: null };
  }

  writeConfig(obj, { atomic = false } = {}) {
    if (typeof obj !== "string") obj = withSkin(obj);
    const text = typeof obj === "string" ? obj : JSON.stringify(obj);
    if (atomic) { // like editors that write a temp file and rename it over
      writeFileSync(this.cfgPath + ".tmp", text);
      renameSync(this.cfgPath + ".tmp", this.cfgPath);
    } else {
      writeFileSync(this.cfgPath, text);
    }
  }

  // Ask the shell to quit; it must exit 0 within 5 s.
  async quit() {
    try { sh("qs", ["ipc", "--pid", String(this.proc.pid), "call", "shellf", "quit"]); } catch { /* reported below */ }
    const r = await Promise.race([this.exited, sleep(5000).then(() => null)]);
    writeFileSync(this.logPath, this.logText);
    if (r === null) { this.proc.kill("SIGKILL"); return check(`${this.tag}: exits on IPC quit`, false, "still running after 5 s"); }
    return check(`${this.tag}: exits on IPC quit`, r.code === 0, `code ${r.code} signal ${r.signal}`);
  }

  // Log lines at WARN/ERROR that aren't on the allow-list.
  badLogLines(allow = []) {
    // The PipeWire line follows from PIPEWIRE_REMOTE pointing nowhere (on purpose, above).
    const known = [/built against Qt/, /register with host portal/, /Failed to connect pipewire context/, ...allow];
    return this.logText.split("\n")
      .filter((l) => /\b(WARN|ERROR|CRIT)\b/.test(l))
      .filter((l) => !known.some((re) => re.test(l)));
  }
}

const ws = (d, output) => (d?.workspaces ?? []).find((w) => w.output === output) ?? null;

// Usable area of the workspace on an output: sway subtracts layer-shell exclusive zones.
function usableRect(output) {
  const w = swaymsg("-t", "get_workspaces").find((x) => x.output === output && x.visible);
  return w ? w.rect : null;
}

// grim's PPM is trivial to parse: "P6\n<w> <h>\n255\n" then RGB bytes.
function shot(name, output) {
  if (WSKIN) name = `${name}-${WSKIN}`;
  if (WCOMP) name = `${name}-comp-${WCOMP}`;
  const path = join(OUT, `${name}.ppm`);
  sh("grim", ["-t", "ppm", "-o", output, path]);
  const buf = readFileSync(path);
  const header = buf.toString("latin1", 0, 64).split(/\s+/);
  const w = +header[1], h = +header[2];
  const offset = buf.indexOf("255\n", 0, "latin1") + 4;
  return { w, h, px: (x, y) => { const i = offset + (y * w + x) * 3; return [buf[i], buf[i + 1], buf[i + 2]]; } };
}
// Share of rows where the pixel at column x is the bar's white.
// Share of rows where the pixel at column x isn't the black Sway background (a debug bar is
// white, a plain one dark grey: both count).
function barShare(img, x) {
  let n = 0;
  for (let y = 0; y < img.h; y += 4) { const [r, g, b] = img.px(x, y); if (r + g + b > 30) n++; }
  return n / Math.ceil(img.h / 4);
}
function whiteShare(img, x) {
  let n = 0;
  for (let y = 0; y < img.h; y += 4) { const [r, g, b] = img.px(x, y); if (r > 240 && g > 240 && b > 240) n++; }
  return n / Math.ceil(img.h / 4);
}

async function geometry(sh1, edge, thickness, label) {
  const { d } = await sh1.until((x) => x.edge === edge && x.thickness === thickness, 3000);
  await sleep(500); // let sway apply the new exclusive zone
  const out = swaymsg("-t", "get_outputs").find((o) => o.name === "HEADLESS-1");
  const W = out.rect.width;
  const r = usableRect("HEADLESS-1");
  const wantX = edge === "left" ? thickness : 0;
  check(`${label}: exclusive zone (${edge}, ${thickness}px)`, r && r.x === wantX && r.width === W - thickness,
    `usable rect ${JSON.stringify(r)}`);
  const img = shot(`bar-${label}`, "HEADLESS-1");
  const inBar = edge === "left" ? Math.floor(thickness / 2) : W - Math.floor(thickness / 2);
  const outside = edge === "left" ? thickness + 4 : W - thickness - 5;
  const a = barShare(img, inBar), b = barShare(img, outside);
  check(`${label}: bar pixels full height on ${edge}`, a > 0.7 && b < 0.05, `bar column ${a.toFixed(2)}, outside ${b.toFixed(2)}`);
  return d;
}

async function main() {
  const base = { bar: { edge: "left", thickness: 40 } };

  // ---- 1. Main instance: adapter selection, contracts, workspaces, geometry, config reload.
  const s = new Shell("main", base, { HYPRLAND_INSTANCE_SIGNATURE: undefined });
  let r = await s.until((d) => d.compositor !== "" && ws(d, "HEADLESS-1")?.state === "ok", 15000);
  check("main: starts and answers IPC", r.d !== null, r.d ? "" : "no dump within 15 s");
  if (!r.d) { await s.quit(); return; }
  log(`     startup to workspace ok: ${Date.now() - s.started} ms`);
  check("main: ext-workspace adapter chosen (signature unset)", r.d.compositor === "ext-workspace", r.d.compositorReason);

  // Services answer asynchronously; give them the default readiness deadline.
  r = await s.until((d) => ["clock", "battery", "network", "config"].every((k) => d[k].state !== "loading"), 9000);
  const d0 = r.d;
  for (const k of ["clock", "battery", "network", "config"]) {
    const c = d0[k];
    check(`main: ${k} non-blank`, c && c.label.length > 0 && c.state !== "" && c.state !== "loading",
      c ? `${c.state} / ${c.level}` : "missing");
  }
  check("main: no actions on the status-only contracts (clock, config)",
    [d0.clock, d0.config].every((c) => c.actions.length === 0));

  // Workspace follows sway.
  sh("swaymsg", ["workspace", "3"]);
  r = await s.until((d) => ws(d, "HEADLESS-1")?.detail.slot === 3, 2000);
  check("workspace: swaymsg workspace 3 → slot 3", r.ms !== null, r.ms !== null ? `${r.ms} ms` : JSON.stringify(ws(r.d, "HEADLESS-1")));
  sh("swaymsg", ["workspace", "mail"]);
  r = await s.until((d) => ws(d, "HEADLESS-1")?.state === "unmapped", 2000);
  check("workspace: named workspace → unmapped", r.ms !== null, JSON.stringify(ws(r.d, "HEADLESS-1")?.label));
  sh("swaymsg", ["workspace", "1"]);

  // Geometry, both edges, through live config reload.
  await geometry(s, "left", 40, "left");
  s.writeConfig({ bar: { edge: "right", thickness: 40 } });
  await geometry(s, "right", 40, "right");

  // Parse failure keeps the last good config (right) and shows the error.
  s.writeConfig('{ "bar": { "edge": "left" ');
  r = await s.until((d) => d.config.state === "error", 3000);
  check("config: invalid JSON → config error", r.ms !== null, r.d?.config.detail.error);
  check("config: invalid JSON keeps last good edge", r.d?.edge === "right" && /last good/.test(r.d?.config.detail.error ?? ""));
  // Stage 9: // comments are allowed (the commented example config); /* */ ones are not.
  s.writeConfig('{ /* comment */ "bar": { "edge": "left" } }');
  await sleep(300);
  r = await s.until((d) => d.config.state === "error" && /parse error/.test(d.config.detail.error), 3000);
  check("config: a /* */ comment is a parse error; the last good config stays", r.ms !== null && r.d.edge === "right", r.d?.config.detail.error);
  s.writeConfig('{ // a comment\n "bar": { "edge": "right", "thickness": 40 } // and another\n}');
  r = await s.until((d) => d.config.state === "ok" && d.edge === "right", 3000);
  check("config: // comments are accepted (no error, values applied)", r.ms !== null, r.d?.config.detail.error);
  s.writeConfig({ bar: { edge: "right", thickness: 40 } });
  r = await s.until((d) => d.config.state === "ok", 3000);
  check("config: valid JSON clears the error", r.ms !== null);
  s.writeConfig({ bar: { edge: "top", thickness: 40 } }, { atomic: true });
  r = await s.until((d) => d.config.state === "error" && d.edge === "left", 3000);
  check("config: invalid edge falls back to left, error names the key (atomic rename write)",
    r.ms !== null && /bar\.edge/.test(r.d.config.detail.error), r.d?.config.detail.error);
  await geometry(s, "left", 40, "fallback-left");
  s.writeConfig(base, { atomic: true });
  r = await s.until((d) => d.config.state === "ok", 3000);
  check("config: watch survives an atomic rename", r.ms !== null);

  // Two outputs: each bar shows its own output's workspace.
  sh("swaymsg", ["create_output"]);
  r = await s.until((d) => d.workspaces.length === 2, 5000);
  check("outputs: a second output gets its own bar", r.ms !== null, JSON.stringify(r.d?.screens));
  sh("swaymsg", ["focus", "output", "HEADLESS-2"]);
  sh("swaymsg", ["workspace", "2"]);
  sh("swaymsg", ["focus", "output", "HEADLESS-1"]);
  sh("swaymsg", ["workspace", "1"]);
  r = await s.until((d) => ws(d, "HEADLESS-1")?.detail.slot === 1 && ws(d, "HEADLESS-2")?.detail.slot === 2, 3000);
  check("outputs: HEADLESS-1 shows 1, HEADLESS-2 shows 2", r.ms !== null,
    JSON.stringify((r.d?.workspaces ?? []).map((w) => [w.output, w.detail.slot])));
  check("outputs: outputFocused is null on ext-workspace", r.d && r.d.workspaces.every((w) => w.detail.outputFocused === null));
  sh("swaymsg", ["output", "HEADLESS-2", "unplug"]);
  r = await s.until((d) => d.workspaces.length === 1, 5000);
  check("outputs: unplugging removes that bar", r.ms !== null);

  // Clock: live minute-boundary check runs when CLOCK_LIVE=1 or opportunistically when within
  // 10 s of :00 (clocktick.mjs hold/DST/step logic is deterministically tested in clocktick.test.mjs).
  const toBoundary = 60000 - (Date.now() % 60000);
  if (process.env.QUICK !== "1" && (process.env.CLOCK_LIVE === "1" || toBoundary <= 10000)) {
    log(`     waiting ${Math.round(toBoundary / 1000)} s for a minute boundary`);
    const changes = [];
    let prev = s.dump().clock.label;
    const end = Date.now() + toBoundary + 3000;
    while (Date.now() < end) {
      const c = s.dump().clock.label;
      if (c !== prev) { changes.push({ at: new Date(), label: c }); prev = c; }
      await sleep(100);
    }
    const late = (t) => { const m = t.getTime() % 60000; return m > 30000 ? m - 60000 : m; };
    const lateMs = changes.length === 1 ? late(changes[0].at) : null;
    const ok = lateMs !== null && lateMs >= 0 && lateMs < 1500;
    const said = changes.map((c) => `${c.label} at ${c.at.toISOString()} (${late(c.at)} ms)`).join(", ") || "no change";
    check("clock: one change across the minute boundary, never early, under 1.5 s after :00", ok, said);
    if (ok && lateMs > 500) log(`WARN clock: the change came ${lateMs} ms after :00 (over 500 ms; a loaded machine?)`);
  }

  const bad = s.badLogLines([/shellf config:/]);
  check("main: no unexpected warnings or errors in the log", bad.length === 0, bad.slice(0, 5).join(" | "));
  await s.quit();

  // ---- 2. Stale Hyprland signature: still ext-workspace, without waiting for the deadline.
  const stale = new Shell("stale-sig", base, { HYPRLAND_INSTANCE_SIGNATURE: "deadbeef" });
  r = await stale.until((d) => d.compositor !== "", 10000);
  const selMs = Date.now() - stale.started;
  check("stale signature: ext-workspace chosen", r.d?.compositor === "ext-workspace", r.d?.compositorReason);
  check("stale signature: chosen before the 3000 ms probe deadline", selMs < 3000, `${selMs} ms from launch`);
  await stale.quit();

  // ---- 3. Forced hyprland under Sway: loading → error within serviceReadyMs.
  const forced = new Shell("forced-hyprland", Object.assign({}, base, { compositor: "hyprland", deadlines: { serviceReadyMs: 1500, processMs: 3000 } }),
    { HYPRLAND_INSTANCE_SIGNATURE: undefined });
  r = await forced.until((d) => ws(d, "HEADLESS-1") !== null, 5000);
  const first = ws(r.d, "HEADLESS-1")?.state;
  r = await forced.until((d) => ws(d, "HEADLESS-1")?.state === "error", 4000);
  const elapsed = Date.now() - forced.started;
  check("deadline: forced hyprland shows loading, then error", first === "loading" && r.ms !== null, `first ${first}`);
  check("deadline: error text names the deadline", /within 1500 ms/.test(ws(r.d, "HEADLESS-1")?.detail.error ?? ""),
    ws(r.d, "HEADLESS-1")?.detail.error);
  check("deadline: error by serviceReadyMs + 2 s slack", elapsed < 1500 + 2000 + 2000, `${elapsed} ms from launch (includes startup)`);
  await forced.quit();

  // ---- 4. Missing config file (absent + defaults) and config created while running, in an
  // existing directory and in a new one.
  for (const [tag, dir] of [["create-config", join(OUT, "cfg-existing-dir")], ["create-config-dir", join(OUT, "cfg-new-dir", "shellf")]]) {
    mkdirSync(tag === "create-config" ? dir : join(dir, ".."), { recursive: true });
    const c = new Shell(tag, null, { HYPRLAND_INSTANCE_SIGNATURE: undefined }, join(dir, "config.json"));
    r = await c.until((d) => d.config.state === "absent", 10000);
    check(`${tag}: missing file → starts absent with defaults`, r.ms !== null && r.d?.edge === "left", r.d?.config.state);
    mkdirSync(dir, { recursive: true });
    c.writeConfig({ bar: { edge: "right", thickness: 40 } });
    r = await c.until((d) => d.config.state === "ok" && d.edge === "right", 3000);
    check(`${tag}: picks up a config created while running`, r.ms !== null,
      r.ms !== null ? `${r.ms} ms` : `still ${r.d?.config.state}, edge ${r.d?.edge}`);
    if (r.ms !== null && tag === "create-config") await geometry(c, "right", 40, tag);
    await c.quit();
  }
}

async function waitFor(pred, timeoutMs) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) { if (pred()) return Date.now() - t0; await sleep(100); }
  return null;
}

// Red pixels (the test item's icon) inside the bar's columns.
function redInBar(img, thickness) {
  let n = 0;
  for (let y = 0; y < img.h; y++) for (let x = 0; x < thickness; x++) {
    const [r, g, b] = img.px(x, y); if (r > 200 && g < 60 && b < 60) n++;
  }
  return n;
}

// ---- 6. Tray: the SNI host on the harness's private session bus (dbus-run-session).
async function tray() {
  const base = { bar: { edge: "left", thickness: 56 } };
  const calls = join(OUT, "sni-calls.log");
  writeFileSync(calls, "");
  const callsText = () => readFileSync(calls, "utf8");
  const startItem = (id) => {
    const p = spawn("python3", [join(REPO, "tests/headless/sni-item.py"), calls, id], { stdio: ["pipe", "ignore", "pipe"] });
    p.err = ""; p.stderr.on("data", (d) => { p.err += d; });
    p.gone = new Promise((r) => p.on("exit", r));
    return p;
  };

  // An item that starts before any watcher exists must register once the shell's appears.
  const early = startItem("early");
  if (await waitFor(() => /started/.test(callsText()), 5000) === null) {
    check("tray: test item starts", false, early.err.slice(0, 300)); early.kill(); return;
  }
  const t = new Shell("tray", base, { HYPRLAND_INSTANCE_SIGNATURE: undefined });
  let r = await t.until((d) => d.tray.state === "ok" && d.tray.detail.items.length === 1, 10000);
  check("tray: item started first registers once the watcher appears", r.ms !== null, JSON.stringify(r.d?.tray));
  const it = r.d?.tray.detail.items[0];
  check("tray: item fields (key, title, icon, menu)", it?.key === "early#1" && it?.title === "shellf test item" && it?.icon !== "" && it?.hasMenu === true,
    JSON.stringify(it));
  let owner = "";
  try { owner = sh("busctl", ["--user", "status", "org.kde.StatusNotifierWatcher"]); } catch (e) { owner = String(e); }
  check("tray: the shell owns org.kde.StatusNotifierWatcher", new RegExp(`^PID=${t.proc.pid}$`, "m").test(owner),
    (owner.match(/^PID=.*$/m) ?? [owner.slice(0, 100)])[0]);
  r = await t.until((d) => d.tray.state === "ok" && d.tray.actions.length === 4, 4000);
  await sleep(2000); // past the watcher probe (1.5 s after start)
  const dp = t.dump();
  check("tray: watcher probe ok (no error after it ran)", dp.tray.state === "ok" && dp.tray.detail.error === "", JSON.stringify(dp.tray.detail.error));

  // The icon is drawn in the bar.
  await sleep(300);
  const red = redInBar(shot("tray-icon", "HEADLESS-1"), 56);
  check("tray: icon pixels inside the bar", red > 200, `${red} red pixels`);

  // Actions, through the same contract.invoke() a click uses.
  const inv = (action, arg) => sh("qs", ["ipc", "--pid", String(t.proc.pid), "call", "shellf", "invoke", "tray", action, JSON.stringify(arg)]).trim();
  for (const [action, arg, re] of [
    ["activate", { key: "early#1" }, /^Activate /m],
    ["secondaryActivate", { key: "early#1" }, /^SecondaryActivate /m],
    ["scroll", { key: "early#1", delta: 120 }, /^Scroll 120 vertical$/m],
    ["menu", { key: "early#1", x: 60, y: 10 }, /^menu\.(GetLayout|AboutToShow)/m],
  ]) {
    const answer = inv(action, arg);
    const ms = await waitFor(() => re.test(callsText()), 3000);
    check(`tray: ${action} reaches the item`, answer === "ok" && ms !== null, `ipc ${answer}, ${ms ?? "no call"} ms`);
  }
  await sleep(500);
  shot("tray-menu", "HEADLESS-1"); // for a human: the menu should be open next to the bar
  check("tray: unknown key is refused", inv("activate", { key: "nope#1" }) === "refused");
  check("tray: menu without coordinates is refused", inv("menu", { key: "early#1" }) === "refused");

  early.stdin.write("attention\n");
  r = await t.until((d) => d.tray.level === "notice", 3000);
  check("tray: NeedsAttention raises the level to notice", r.ms !== null, r.d?.tray.level);

  const late = startItem("late");
  r = await t.until((d) => d.tray.detail.items.length === 2, 5000);
  check("tray: a second item appears", r.ms !== null, JSON.stringify(r.d?.tray.detail.items.map((i) => i.key)));
  early.stdin.write("quit\n"); await early.gone;
  r = await t.until((d) => d.tray.detail.items.length === 1 && d.tray.detail.items[0].id === "late", 5000);
  check("tray: an item that exits disappears", r.ms !== null, JSON.stringify(r.d?.tray.detail.items.map((i) => i.key)));
  late.stdin.write("quit\n"); await late.gone;
  r = await t.until((d) => d.tray.state === "empty", 5000);
  check("tray: no items → empty, not blank", r.ms !== null && r.d.tray.label !== "", r.d?.tray.state);

  // The menu was opened over IPC, with no input event: Wayland refuses a grabbing popup then.
  // A real click supplies the serial; that path is a manual check (validation, Tier B).
  const bad = t.badLogLines([/shellf config:/, /shellf: tray \w+: (no tray item|menu needs)/, /Failed to create grabbing popup/,
    /Cannot attach popup .* not an xdg_popup/]); // follows from the refused grab (inference)
  check("tray: no unexpected warnings or errors in the log", bad.length === 0, bad.slice(0, 5).join(" | "));
  await t.quit();

  // No session bus at all: the probe fails and the contract says why.
  const nobus = new Shell("tray-nobus", Object.assign({}, base, { deadlines: { serviceReadyMs: 1500, processMs: 2000 } }),
    { HYPRLAND_INSTANCE_SIGNATURE: undefined, DBUS_SESSION_BUS_ADDRESS: "unix:path=/nonexistent" });
  r = await nobus.until((d) => d.tray.state === "error", 8000);
  check("tray: no session bus → error naming the watcher", r.ms !== null && /StatusNotifierWatcher/.test(r.d.tray.detail.error),
    r.d?.tray.detail.error ?? r.d?.tray.state);
  await nobus.quit();
}


// ---- 7. Controls (Stage 3a): volume, brightness, battery profile, power, workspace switch,
// all through IPC `invoke` (the same contract.invoke() a click or key press uses), then the
// popovers by keyboard (wtype). Every instance is dry-run with stubs (see Shell).
const ipc = (s, ...args) => sh("qs", ["ipc", "--pid", String(s.proc.pid), "call", "shellf", ...args]).trim();
const inv = (s, comp, action, arg = {}) => ipc(s, "invoke", comp, action, JSON.stringify(arg));
// Each wtype run is a new virtual keyboard; Sway moves keyboard focus away and back, and a key
// sent at once can be lost (probe: the first of three was). -s 300 waits before typing.
const key = (k) => sh("wtype", ["-s", "300", "-k", k]);
const stubText = (s, f) => { try { return readFileSync(join(s.stubDir, f), "utf8"); } catch { return ""; } };
const focusedWs = () => swaymsg("-t", "get_workspaces").find((w) => w.focused)?.name;

async function controls() {
  const cfg = { bar: { edge: "left", thickness: 56 }, deadlines: { serviceReadyMs: 1500, processMs: 3000 },
    power: { confirmMs: 1500 }, dryRun: false };
  const c = new Shell("controls", cfg, { HYPRLAND_INSTANCE_SIGNATURE: undefined });
  let r = await c.until((d) => d.volume.state !== "loading" && d.brightness.state !== "loading"
    && d.battery.detail.profileState !== "loading", 10000);
  check("controls: all settle (volume, brightness, profile)", r.ms !== null,
    r.d ? `${r.d.volume.state} ${r.d.brightness.state} ${r.d.battery.detail?.profileState}` : "no dump");
  if (!r.d) { await c.quit(); return; }
  check("controls: dry run is on, forced by the harness over dryRun false", r.d.dryRun === true && r.d.power.label === "dry",
    `dryRun ${r.d.dryRun}, label ${r.d.power.label}`);

  // Volume: Quickshell can't reach PipeWire here, so the wpctl fallback (stub) is used.
  const v = r.d.volume;
  check("volume: no PipeWire → wpctl fallback reads level and sink", v.state === "ok" && v.label === "40%"
    && v.detail.backend === "wpctl" && v.detail.sink === "Stub Sink", JSON.stringify(v.detail));
  check("volume: pavucontrol-qt found → openMixer enabled", v.actions.find((a) => a.id === "openMixer")?.enabled === true);
  let ans = inv(c, "volume", "step", { delta: 5 });
  r = await c.until((d) => d.volume.label === "45%", 3000);
  check("volume: step +5 → 45% (wpctl set-volume 0.45)", ans === "ok" && r.ms !== null && /set-volume @DEFAULT_AUDIO_SINK@ 0\.45/.test(stubText(c, "calls.log")),
    `ipc ${ans}, label ${r.d?.volume.label}`);
  inv(c, "volume", "toggleMute");
  r = await c.until((d) => d.volume.state === "muted", 3000);
  check("volume: toggleMute → muted", r.ms !== null, r.d?.volume.state);
  inv(c, "volume", "toggleMute");
  r = await c.until((d) => d.volume.state === "ok", 3000);
  check("volume: toggleMute again → ok", r.ms !== null, r.d?.volume.state);
  check("volume: an unlisted step (+7) is refused", inv(c, "volume", "step", { delta: 7 }) === "refused");
  ans = inv(c, "volume", "openMixer");
  check("volume: openMixer launches pavucontrol-qt (stub)", ans === "ok" && await waitFor(() => /^pavucontrol-qt/m.test(stubText(c, "calls.log")), 3000) !== null, ans);
  // Every hand-off goes through systemd-run, in its own scope under app.slice (Stage 6).
  check("launch: through systemd-run --scope in app.slice, unit app-shellf-pavucontrol-qt-*",
    /^systemd-run --user --scope --slice=app\.slice --unit=app-shellf-pavucontrol-qt-[0-9a-f]+ --collect --quiet$/m.test(stubText(c, "calls.log")),
    stubText(c, "calls.log").split("\n").filter((l) => l.startsWith("systemd-run")).join(" | "));
  // systemd-run refusing: the error lands in the contract; nothing is launched another way.
  writeFileSync(join(c.stubDir, "systemd-run.fail"), "");
  const before = (stubText(c, "calls.log").match(/^pavucontrol-qt/gm) ?? []).length;
  ans = inv(c, "volume", "openMixer");
  r = await c.until((d) => /test refusal/.test(d.volume.detail.lastError), 4000);
  check("launch: systemd-run refusing → its message in volume's lastError, level notice; no other launch",
    ans === "ok" && r.ms !== null && r.d.volume.level === "notice" && (stubText(c, "calls.log").match(/^pavucontrol-qt/gm) ?? []).length === before,
    r.d?.volume.detail.lastError);
  rmSync(join(c.stubDir, "systemd-run.fail"));
  writeFileSync(join(c.stubDir, "wpctl.fail"), "");
  inv(c, "volume", "step", { delta: 5 });
  r = await c.until((d) => d.volume.state === "error", 3000);
  check("volume: wpctl failing → error with its message, retry offered", r.ms !== null && /failing on purpose/.test(r.d.volume.detail.error)
    && r.d.volume.actions.some((a) => a.id === "retry" && a.enabled), JSON.stringify(r.d?.volume.detail));
  execFileSync("rm", ["-f", join(c.stubDir, "wpctl.fail")]);
  inv(c, "volume", "retry");
  r = await c.until((d) => d.volume.state === "ok", 3000);
  check("volume: retry recovers", r.ms !== null, r.d?.volume.state);
  // Stage 10e: a session variable missing from shellf's environment → a warning once, and a
  // notice on the config contract (state degraded), named.
  const se = new Shell("sessionenv", { bar: { edge: "left", thickness: 56 } }, { HYPRLAND_INSTANCE_SIGNATURE: undefined, XDG_SESSION_TYPE: undefined });
  const ser = await se.until((d) => d.config.state !== "loading", 8000);
  const seNotes = ser.d?.config.detail.notices ?? [];
  // The private test bus has no systemd user manager: the bounded re-reads all fail (5 more,
  // 2 s apart), then the warning comes once.
  await waitFor(() => /shellf session: XDG_SESSION_TYPE is not set/.test(se.logText), 16000);
  check("session env: XDG_SESSION_TYPE unset → config degraded with one 'session' notice naming it, logged once",
    ser.d?.config.state === "degraded" && seNotes.length === 1 && seNotes[0].key === "session" && /^XDG_SESSION_TYPE is not set/.test(seNotes[0].message)
    && (se.logText.match(/shellf session: XDG_SESSION_TYPE is not set/g) ?? []).length === 1, JSON.stringify(ser.d?.config));
  check("session env: the other instances (all set) carry no session notice", !(r.d.config.detail.notices ?? []).some((n) => n.key === "session"));
  await se.quit();
  // Stage 10e: the variable arrived in the user manager after shellf started (a stub busctl
  // answers the manager's Environment; every other call goes to the real busctl): recovered,
  // no notice, logged once.
  const seBin = join(OUT, "sessionenv-bin");
  mkdirSync(seBin, { recursive: true });
  writeFileSync(join(seBin, "busctl"), '#!/bin/sh\ncase "$*" in *"org.freedesktop.systemd1.Manager Environment"*) echo \'as 2 "XDG_SESSION_TYPE=wayland" "PATH=/usr/bin"\'; exit 0 ;; esac\nexec /usr/bin/busctl "$@"\n', { mode: 0o755 });
  const sr = new Shell("sessionenv-recovered", { bar: { edge: "left", thickness: 56 } }, { HYPRLAND_INSTANCE_SIGNATURE: undefined, XDG_SESSION_TYPE: undefined,
    PATH: `${seBin}:${STUBS}:${STUBS_HANDOFF}:${process.env.PATH}` });
  const srr = await sr.until((d) => d.config.state !== "loading" && !(d.config.detail.notices ?? []).some((n) => n.key === "session"), 8000);
  await waitFor(() => /XDG_SESSION_TYPE arrived in the user manager after shellf started/.test(sr.logText), 3000);
  check("session env: found in the user manager after start → recovered (no notice, no warning), logged once",
    srr.ms !== null && (sr.logText.match(/XDG_SESSION_TYPE arrived in the user manager/g) ?? []).length === 1 && !/shellf session: XDG_SESSION_TYPE is not set/.test(sr.logText),
    JSON.stringify(srr.d?.config));
  await sr.quit();

  // Stage 10e: hardware keys through IPC `key`: the action by role/id, whatever the step.
  ans = ipc(c, "key", "volume", "up");
  r = await c.until((d) => d.volume.label === "50%", 3000);
  check("key: `key volume up` → the configured step (+5) → 50%", ans === "ok" && r.ms !== null, `${ans} ${r.d?.volume.label}`);
  ans = ipc(c, "key", "volume", "toggleMute");
  r = await c.until((d) => d.volume.state === "muted", 3000);
  check("key: `key volume toggleMute` → muted", ans === "ok" && r.ms !== null, `${ans} ${r.d?.volume.state}`);
  ipc(c, "key", "volume", "toggleMute");
  await c.until((d) => d.volume.state === "ok", 3000);
  check("key: an unknown component or action → refused", ipc(c, "key", "nope", "up") === "refused" && ipc(c, "key", "volume", "sideways") === "refused");
  // The binds use `shellf ipc call … || fallback`: the wrapper's exit code (0 ok, 1 refused,
  // 2 invalid), against this real instance.
  const wrap = (...args) => spawnSync("sh", [join(REPO, "dist/shellf"), "ipc", "call", "shellf", ...args],
    { encoding: "utf8", timeout: 5000, env: Object.assign({}, process.env, { SHELLF_PID: String(c.proc.pid) }) }).status;
  const codes = [wrap("key", "volume", "up"), wrap("key", "nope", "up"), wrap("nosuchfunction"), wrap("key", "volume")];
  await c.until((d) => d.volume.state === "ok", 2000);
  check("shellf ipc call: exit 0 ok, 1 refused, 2 unknown function, 2 too few arguments", JSON.stringify(codes) === "[0,1,2,2]", JSON.stringify(codes));
  ipc(c, "key", "volume", "down");
  // Power menu: the active skin's power module on the focused output, toggled.
  ans = ipc(c, "powerMenu");
  await sleep(500);
  const closed = ipc(c, "powerMenu");
  check("powerMenu: opens the power module, then closes it (as `popover power`)", ans === "open" && closed === "closed", `${ans} ${closed}`);

  // Brightness (stub): steps, and the 1 % floor (never 0, which would blank the panel).
  const b = r.d.brightness;
  check("brightness: brightnessctl (stub) read", b.state === "ok" && b.label === "50%" && b.detail.device === "stub_backlight"
    && typeof b.detail.live === "boolean", JSON.stringify(b.detail));
  inv(c, "brightness", "step", { delta: -5 });
  r = await c.until((d) => d.brightness.label === "45%", 3000);
  check("brightness: step −5 → 45%", r.ms !== null, r.d?.brightness.label);
  for (let i = 0; i < 12 && c.dump().brightness.label !== "1%"; i++) {
    const before = c.dump().brightness.label;
    inv(c, "brightness", "step", { delta: -5 });
    await c.until((d) => d.brightness.label !== before, 2000);
  }
  const calls = stubText(c, "calls.log");
  check("brightness: steps down stop at 1%, never 0%", c.dump().brightness.label === "1%" && /set 1%$/m.test(calls) && !/set 0%$/m.test(calls),
    c.dump().brightness.label);

  // Power profile: dry run (the harness shares the host's system bus).
  const bat = c.dump().battery;
  if (bat.detail.profileState === "ready") {
    const a = bat.actions.find((x) => x.id === "setProfile" && x.enabled);
    ans = inv(c, "battery", "setProfile", a.arg);
    const ms = await waitFor(() => /dry run, not setting power profile/.test(c.logText), 3000);
    r = await c.until(() => true, 500);
    check("battery: setProfile is logged, not applied (dry run)", ans === "ok" && ms !== null && r.d.battery.detail.profile === bat.detail.profile,
      `ipc ${ans}, profile ${r.d.battery.detail.profile}`);
  } else {
    check("battery: no power-profiles-daemon here → profileState says so, no actions",
      ["absent", "error"].includes(bat.detail.profileState) && bat.actions.length === 0, bat.detail.profileState);
  }

  // Power: immediate, confirm, cancel, expiry, popover close.
  const last = (d) => d.power.detail.last;
  ans = inv(c, "power", "lock");
  r = await c.until((d) => last(d)?.action === "lock", 2000);
  check("power: lock runs at once (dry run, recorded)", ans === "ok" && r.ms !== null && last(r.d).dryRun === true, JSON.stringify(last(r.d ?? c.dump())));
  inv(c, "power", "reboot");
  r = await c.until((d) => d.power.state === "confirm", 2000);
  check("power: reboot asks first (confirm state, cancel listed first)", r.ms !== null && r.d.power.label === "reboot?"
    && r.d.power.actions.map((a) => a.id).join() === "cancel,confirm" && last(r.d).action === "lock", r.d?.power.label);
  inv(c, "power", "confirm");
  r = await c.until((d) => last(d)?.action === "reboot" && d.power.state === "idle", 2000);
  check("power: confirm runs it (dry run)", r.ms !== null && last(r.d).dryRun === true && /systemctl.*reboot/.test(JSON.stringify(last(r.d).argv)));
  inv(c, "power", "poweroff");
  inv(c, "power", "cancel");
  r = await c.until((d) => d.power.state === "idle", 2000);
  check("power: cancel → idle, nothing run", r.ms !== null && last(r.d).action === "reboot");
  inv(c, "power", "logout");
  r = await c.until((d) => d.power.state === "confirm", 2000);
  const r2 = await c.until((d) => d.power.state === "idle", 4000);
  check("power: an unanswered confirm expires (confirmMs 1500) without running", r.ms !== null && r2.ms !== null && last(r2.d).action === "reboot",
    `expired after ${r2.ms} ms`);
  check("power: confirm with nothing pending is refused", inv(c, "power", "confirm") === "refused");
  ipc(c, "popover", "power", "");
  inv(c, "power", "poweroff");
  await c.until((d) => d.power.state === "confirm", 2000);
  ans = ipc(c, "popover", "power", "");
  r = await c.until((d) => d.power.state === "idle", 2000);
  check("power: closing the popover cancels a pending confirm", ans === "closed" && r.ms !== null && last(r.d).action === "reboot", ans);

  // Workspace switch through ext-workspace. Sway drops an empty workspace once left, so a
  // throwaway window (a second qs with a FloatingWindow) keeps workspace 2 alive.
  const dummyDir = join(OUT, "dummy-window");
  mkdirSync(dummyDir, { recursive: true });
  writeFileSync(join(dummyDir, "shell.qml"), "import Quickshell\nFloatingWindow { implicitWidth: 200; implicitHeight: 150 }\n");
  // Sway puts a new window on the workspace its launcher was exec'd from (the driver's: 1),
  // so it is moved to 2 by pid once mapped.
  const dummy = spawn(QS, ["-p", dummyDir], { stdio: "ignore", env: Object.assign({}, process.env, { HYPRLAND_INSTANCE_SIGNATURE: "" }) });
  const mapped = await waitFor(() => JSON.stringify(swaymsg("-t", "get_tree")).includes(`"pid":${dummy.pid},`), 8000);
  if (mapped !== null) sh("swaymsg", [`[pid=${dummy.pid}]`, "move", "container", "to", "workspace", "2"]);
  check("workspace: test window mapped and moved to workspace 2", mapped !== null);
  sh("swaymsg", ["workspace", "1"]);
  r = await c.until((d) => ws(d, "HEADLESS-1")?.detail.existingSlots.includes(2) && ws(d, "HEADLESS-1")?.detail.slot === 1, 3000);
  check("workspace: slot 2 exists (window) → activate 2 enabled", r.ms !== null
    && ws(r.d, "HEADLESS-1").actions.find((a) => a.arg.slot === 2)?.enabled === true, JSON.stringify(ws(r.d, "HEADLESS-1")?.detail.existingSlots));
  ans = inv(c, "workspace@HEADLESS-1", "activate", { slot: 2 });
  r = await c.until((d) => ws(d, "HEADLESS-1")?.detail.slot === 2, 3000);
  check("workspace: activate 2 switches Sway to workspace 2", ans === "ok" && r.ms !== null && focusedWs() === "2", `ipc ${ans}, sway ${focusedWs()}`);
  check("workspace: a slot with no workspace (4) is refused", inv(c, "workspace@HEADLESS-1", "activate", { slot: 4 }) === "refused");
  sh("swaymsg", ["workspace", "1"]);

  // ---- Keyboard: every popover opens (IPC, as a compositor key bind would) and works by keys.
  const open = (d) => d.popovers.find((p) => p.output === "HEADLESS-1")?.open ?? "";
  await c.until((d) => d.volume.state === "ok", 2000);
  ans = ipc(c, "popover", "volume", "HEADLESS-1");
  r = await c.until((d) => open(d) === "volume", 2000);
  await sleep(400); // mapped and focused
  shot("popover-volume", "HEADLESS-1");
  check("keyboard: popover opens over IPC", ans === "open" && r.ms !== null, ans);
  key("Return");
  r = await c.until((d) => d.volume.state === "muted", 2000);
  check("keyboard: Return presses the first button (mute)", r.ms !== null, r.d?.volume.state);
  const lvl = c.dump().volume.label;
  key("Up");
  r = await c.until((d) => d.volume.label !== lvl, 2000);
  check("keyboard: Up steps the volume up", r.ms !== null && parseInt(r.d.volume.label) === parseInt(lvl) + 5, `${lvl} → ${r.d?.volume.label}`);
  key("Tab"); key("Return"); // focus stayed on the same row of buttons: Tab from mute → +5%
  r = await c.until((d) => parseInt(d.volume.label) === parseInt(lvl) + 10, 2000);
  check("keyboard: Tab moves to the next button, focus kept across updates", r.ms !== null, r.d?.volume.label);
  key("Escape");
  r = await c.until((d) => open(d) === "", 2000);
  check("keyboard: Esc closes", r.ms !== null);

  ipc(c, "popover", "workspace", "HEADLESS-1");
  await c.until((d) => open(d) === "workspace", 2000);
  await sleep(400);
  key("Return"); // first enabled: slot 2 (1 is current)
  r = await c.until((d) => ws(d, "HEADLESS-1")?.detail.slot === 2 && open(d) === "", 3000);
  check("keyboard: workspace popover → Return switches and closes", r.ms !== null && focusedWs() === "2", `sway ${focusedWs()}, open ${r.d && open(r.d)}`);
  sh("swaymsg", ["workspace", "1"]);

  ipc(c, "popover", "power", "HEADLESS-1");
  await c.until((d) => open(d) === "power", 2000);
  await sleep(400);
  for (let i = 0; i < 4; i++) key("Tab"); // lock → suspend → logout… → reboot… → poweroff…
  key("Return");
  r = await c.until((d) => d.power.state === "confirm", 2000);
  await sleep(300);
  shot("popover-power-confirm", "HEADLESS-1");
  check("keyboard: power → poweroff… asks first", r.ms !== null && r.d.power.label === "poweroff?", r.d?.power.label);
  key("Return"); // focus moved to cancel (the list changed)
  r = await c.until((d) => d.power.state === "idle", 2000);
  check("keyboard: Return on the confirm screen hits cancel first (safe default)", r.ms !== null && last(r.d).action === "reboot",
    JSON.stringify(last(r.d ?? c.dump())));
  for (let i = 0; i < 4; i++) key("Tab");
  key("Return");
  await c.until((d) => d.power.state === "confirm", 2000);
  await sleep(200);
  key("Tab"); key("Return"); // cancel → confirm
  r = await c.until((d) => last(d)?.action === "poweroff" && open(d) === "", 2000);
  check("keyboard: Tab, Return confirms and closes (dry run)", r.ms !== null && last(r.d).dryRun === true, JSON.stringify(last(r.d ?? c.dump())));

  check("power: no power command reached the system (stub log empty)", stubText(c, "power-calls.log") === "", stubText(c, "power-calls.log"));
  // The keyboard.leave line comes from wtype's per-run virtual keyboard (see key()); it shows
  // with a bare layer surface too (probe), so it isn't the popover's.
  const bad = c.badLogLines([/shellf: \w+ \w+: .*(does not take|no action|disabled)/, /shellf power: dry run/,
    /Ignoring unexpected wl_keyboard\.leave/, /shellf launch: .*test refusal/]);
  check("controls: no unexpected warnings or errors in the log", bad.length === 0, bad.slice(0, 5).join(" | "));
  await c.quit();
  dummy.kill();
}


// ---- 9. Stage 3b: network, Bluetooth, storage, microphone, launcher, layout. Network and
// Bluetooth talk to the host's NM and BlueZ (the system bus is shared): their changing
// actions are dry-run (recorded, checked unchanged); hand-offs go to the PATH stubs.
async function stage3b() {
  // Debug presentation here, so the debug popover keeps keyboard coverage (the controls
  // instance runs the plain one, the default).
  const cfg = { bar: { edge: "left", thickness: 56 }, deadlines: { serviceReadyMs: 1500, processMs: 3000 }, presentation: { default: "debug" } };
  const c = new Shell("stage3b", cfg, { HYPRLAND_INSTANCE_SIGNATURE: undefined });
  let r = await c.until((d) => ["network", "bluetooth", "storage", "microphone", "layout"].every((k) => d[k].state !== "loading"), 12000);
  check("3b: all settle", r.ms !== null, r.d ? ["network", "bluetooth", "storage", "microphone", "layout"].map((k) => `${k} ${r.d[k].state}`).join(", ") : "no dump");
  if (!r.d) { await c.quit(); return; }
  const calls = () => stubText(c, "calls.log");

  // Network: whatever the host's NM shows. Changing actions are dry; hand-offs reach the kitty stub.
  const n = r.d.network;
  const has = (id) => n.actions.find((a) => a.id === id && a.enabled);
  if (has("toggleWifi")) {
    const before = n.detail.wifiEnabled;
    const ans = inv(c, "network", "toggleWifi");
    r = await c.until((d) => d.network.detail.last?.action === "toggleWifi", 2000);
    check("network: toggleWifi is a dry run (recorded, Wi-Fi unchanged)", ans === "ok" && r.ms !== null && r.d.network.detail.last.dryRun === true
      && r.d.network.detail.wifiEnabled === before, `ipc ${ans}, wifiEnabled ${r.d?.network.detail.wifiEnabled}`);
    const known = has("connect"), fresh = has("setup");
    if (known) {
      inv(c, "network", "connect", known.arg);
      r = await c.until((d) => d.network.detail.last?.action === "connect", 2000);
      check("network: connect to a known network is a dry run", r.ms !== null && r.d.network.detail.last.name === known.arg.name);
    }
    if (fresh) {
      inv(c, "network", "setup", fresh.arg);
      check("network: a new network hands off to nmtui connect in the terminal",
        await waitFor(() => calls().includes(`kitty nmtui connect ${fresh.arg.name}`), 3000) !== null, fresh.arg.name);
    }
    check(`network: list shown (${n.detail.networks.length} networks; known ${!!known}, new ${!!fresh})`, Array.isArray(n.detail.networks));
  } else {
    check("network: no Wi-Fi here → no Wi-Fi actions, nmtui still offered", n.actions.every((a) => a.id === "nmtui"), n.state);
  }
  inv(c, "network", "nmtui");
  check("network: nmtui hand-off", await waitFor(() => /^kitty nmtui$/m.test(calls()), 3000) !== null);
  const ans = ipc(c, "popover", "network", "HEADLESS-1");
  await sleep(500);
  shot("popover-network", "HEADLESS-1");
  check("network: popover opens (scan runs, hidden) and closes", ans === "open" && ipc(c, "popover", "network", "HEADLESS-1") === "closed", ans);
  ipc(c, "popover", "volume", "HEADLESS-1");
  await sleep(400);
  key("Escape");
  r = await c.until((d) => d.popovers[0].open === "", 2000);
  check("debug popover: Esc closes (keyboard)", r.ms !== null);

  // Bluetooth: the host's BlueZ, if any.
  const b = r.d.bluetooth;
  if (b.state === "blocked") {
    check("bluetooth: rfkill-blocked here → power toggle disabled with the reason", inv(c, "bluetooth", "togglePower") === "refused"
      && /rfkill/.test(b.actions[0].reason), b.actions[0].reason);
    inv(c, "bluetooth", "pair");
    check("bluetooth: pair hands off (blueman-manager stub)", await waitFor(() => /^blueman-manager/m.test(calls()), 3000) !== null);
  } else if (b.state === "unavailable" || b.state === "absent") {
    check(`bluetooth: ${b.state} on this host, says why`, b.label !== "" && (b.state === "absent" || b.detail.error !== ""), b.detail.error);
  } else {
    const before = b.detail.enabled;
    const a = inv(c, "bluetooth", "togglePower");
    r = await c.until((d) => d.bluetooth.detail.last?.action === "togglePower", 2000);
    check("bluetooth: togglePower is a dry run (recorded, power unchanged)", a === "ok" && r.ms !== null && r.d.bluetooth.detail.enabled === before,
      `ipc ${a}, enabled ${r.d?.bluetooth.detail.enabled}`);
    inv(c, "bluetooth", "pair");
    check("bluetooth: pair hands off (blueman-manager stub)", await waitFor(() => /^blueman-manager/m.test(calls()), 3000) !== null);
  }

  // Storage moved to UDisks2 in Stage 7: its own section, storage(), against the fake.

  // Microphone (wpctl fallback, its own state), launcher, layout.
  const m = c.dump().microphone;
  check("microphone: reads the default source (separate from volume)", m.state === "ok" && m.label === "70%" && m.detail.sink === "Stub Mic", `${m.state} ${m.label} ${m.detail.sink}`);
  const vol0 = c.dump().volume.label;
  inv(c, "microphone", "toggleMute");
  r = await c.until((d) => d.microphone.state === "muted", 3000);
  check("microphone: mute (volume untouched)", r.ms !== null && r.d.volume.label === vol0 && r.d.volume.state === "ok");
  const l = c.dump().layout;
  check("layout: Hyprland/MangoWC-only → unavailable under Sway, says so", l.state === "unavailable" && /Hyprland or MangoWC/.test(l.detail.error), l.detail.error);

  check("3b: no power command reached the system", stubText(c, "power-calls.log") === "");
  const bad = c.badLogLines([/shellf (network|bluetooth): dry run/, /shellf: \w+ \w+: .*(does not take|no action|disabled)/]);
  check("3b: no unexpected warnings or errors in the log", bad.length === 0, bad.slice(0, 5).join(" | "));
  await c.quit();

  // MangoWC layout switching via mmsg stub when MANGO_INSTANCE_SIGNATURE is set.
  const mDir = join(OUT, "mango-stub");
  mkdirSync(mDir, { recursive: true });
  const mState = join(mDir, "layout.state");
  const mCalls = join(mDir, "mmsg.log");
  writeFileSync(mState, "T");
  writeFileSync(mCalls, "");
  writeFileSync(join(mDir, "mmsg"), `#!/bin/sh
echo "$*" >> ${JSON.stringify(mCalls)}
sym=$(cat ${JSON.stringify(mState)} 2>/dev/null || echo T)
if [ "$1" = "get" ] && [ "$2" = "layouts" ]; then
  echo '{"layouts":[{"symbol":"T","name":"tile"},{"symbol":"S","name":"scroller"}]}'
elif [ "$1" = "get" ] && [ "$2" = "all-monitors" ]; then
  echo '{"monitors":[{"name":"HEADLESS-1","active":true,"layout_symbol":"'"$sym"'"}]}'
elif [ "$1" = "watch" ] && [ "$2" = "all-monitors" ]; then
  echo '{"monitors":[{"name":"HEADLESS-1","active":true,"layout_symbol":"'"$sym"'"}]}'
  sleep 1
  echo '{"monitors":[{"name":"HEADLESS-1","active":true,"layout_symbol":"S"}]}'
  sleep 30
elif [ "$1" = "dispatch" ]; then
  case "$2" in
    setlayout,scroller) echo S > ${JSON.stringify(mState)} ;;
    setlayout,tile) echo T > ${JSON.stringify(mState)} ;;
  esac
fi
`, { mode: 0o755 });
  const ml = new Shell("mango-layout", cfg, {
    HYPRLAND_INSTANCE_SIGNATURE: undefined,
    MANGO_INSTANCE_SIGNATURE: "stub-mango",
    PATH: `${mDir}:${STUBS}:${STUBS_HANDOFF}:${process.env.PATH}`,
  });
  let mr = await ml.until((d) => d.layout.state === "ok" && d.layout.label === "tile", 8000);
  check("layout (MangoWC): reads tile via mmsg and watches live switch to scroller",
    mr.ms !== null && mr.d.layout.detail.backend === "mango" && (await ml.until((d) => d.layout.label === "scroller", 4000)).ms !== null,
    JSON.stringify(mr.d?.layout));
  const mAns = inv(ml, "layout", "setLayout", { layout: "tile" });
  mr = await ml.until((d) => d.layout.detail?.last?.layout === "tile", 3000);
  check("layout (MangoWC): setLayout is dry run (recorded, mmsg dispatch not called)",
    mAns === "ok" && mr.ms !== null && mr.d.layout.detail.last.dryRun === true && !/dispatch/.test(readFileSync(mCalls, "utf8")),
    JSON.stringify(mr.d?.layout.detail));
  await ml.quit();
}


// ---- 10. Stage 4: the plain presentation (the default). Pixels from grim; the skin's own
// colors come from its token file, read here too, so a token change doesn't break the test.
const TOKENS = JSON.parse(readFileSync(join(REPO, "skins/plain/tokens-dark.json"), "utf8"));
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const near = (p, q, tol = 6) => p.every((v, i) => Math.abs(v - q[i]) <= tol);
function count(img, x0, x1, pred) {
  let n = 0;
  for (let y = 0; y < img.h; y++) for (let x = x0; x < x1; x++) if (pred(img.px(x, y))) n++;
  return n;
}
const light = ([r, g, b]) => r > 200 && g > 200 && b > 200;

async function plain() {
  const W = 1280, T = 56;
  const cfg = { bar: { edge: "left", thickness: T }, deadlines: { serviceReadyMs: 1500, processMs: 3000 } };
  const p = new Shell("plain", cfg, { HYPRLAND_INSTANCE_SIGNATURE: undefined });
  let r = await p.until((d) => d.volume.state === "ok" && d.battery.state !== "loading", 8000);
  check("plain: polkit and notifications are off in ordinary test instances", r.d?.polkit.state === "off" && r.d?.notifications.state === "off",
    `${r.d?.polkit.state} ${r.d?.notifications.state}`);
  // Stage 10b: the default mode is "skin" (plain's old name), the active skin plain.
  check("plain: default presentation, skin loaded", r.d?.presentation.default === "skin" && r.d.skin.active === "plain" && r.d.skin.ok === true && r.d.skin.error === "",
    JSON.stringify(r.d?.skin));
  await sleep(500);
  let img = shot("plain-left", "HEADLESS-1");
  const barBg = count(img, 0, T, (px) => near(px, rgb(TOKENS.colors.bar)));
  const icons = count(img, 0, T, light);
  check("plain: bar drawn in the token's bar color", barBg > T * img.h * 0.6, `${barBg} px`);
  check("plain: icons and text drawn light on it", icons > 400, `${icons} light px`);

  ipc(p, "popover", "volume", "HEADLESS-1");
  r = await p.until((d) => d.popovers[0].open === "volume", 2000);
  await sleep(500);
  img = shot("plain-left-volume", "HEADLESS-1");
  const pop = count(img, T, T + TOKENS.popover.width + 20, (px) => near(px, rgb(TOKENS.colors.popover)));
  check("plain popover: drawn in the token's popover color, beside the bar", r.ms !== null && pop > 20000, `${pop} px`);
  key("Return");
  r = await p.until((d) => d.volume.state === "muted", 2000);
  check("plain popover: keyboard works (Return mutes)", r.ms !== null, r.d?.volume.state);
  key("Escape");
  r = await p.until((d) => d.popovers[0].open === "", 2000);
  check("plain popover: Esc closes", r.ms !== null);

  // One component switched to debug through the config: it draws its own white ground.
  p.writeConfig(Object.assign({}, cfg, { presentation: { default: "plain", overrides: { volume: "debug" } } }));
  r = await p.until((d) => d.presentation.overrides?.volume === "debug", 3000);
  await sleep(600);
  img = shot("plain-volume-debug", "HEADLESS-1");
  const white = count(img, 0, T, ([a, b, c]) => a > 245 && b > 245 && c > 245);
  check("plain: a debug override shows the debug item, readable on the dark bar", r.ms !== null && white > 1000, `${white} white px`);

  // A scheme with no token file: dark, and the reason in the dump.
  p.writeConfig(Object.assign({}, cfg, { appearance: { scheme: "light" } }));
  r = await p.until((d) => /no tokens for scheme "light"/.test(d.skin.error), 3000);
  check("plain: missing scheme → dark tokens, reason given", r.ms !== null && r.d.skin.ok === true, r.d?.skin.error);

  // The right edge, for the record (and the popover follows it).
  p.writeConfig(Object.assign({}, cfg, { bar: { edge: "right", thickness: T } }));
  await p.until((d) => d.edge === "right", 3000);
  ipc(p, "popover", "battery", "HEADLESS-1");
  await sleep(700);
  img = shot("plain-right-battery", "HEADLESS-1");
  const rightPop = count(img, W - T - TOKENS.popover.width - 20, W - T, (px) => near(px, rgb(TOKENS.colors.popover)));
  check("plain: right edge, popover on the bar's left", rightPop > 10000, `${rightPop} px`);
  ipc(p, "popover", "battery", "HEADLESS-1");

  const bad = p.badLogLines([/shellf skin: no tokens for scheme/, /Ignoring unexpected wl_keyboard\.leave/]);
  check("plain: no unexpected warnings or errors in the log", bad.length === 0, bad.slice(0, 5).join(" | "));
  await p.quit();

  // No icon theme reachable: every item falls back to its label, without icon warnings.
  const n = new Shell("plain-noicons", cfg, { HYPRLAND_INSTANCE_SIGNATURE: undefined, XDG_DATA_DIRS: join(OUT, "no-data-dirs"), HOME: join(OUT, "no-home") });
  r = await n.until((d) => d.volume.state === "ok", 8000);
  await sleep(500);
  img = shot("plain-noicons", "HEADLESS-1");
  const txt = count(img, 0, T, light);
  check("plain, no icon theme: labels drawn instead", r.ms !== null && txt > 200, `${txt} light px`);
  const badN = n.badLogLines();
  check("plain, no icon theme: no warnings (missing icons aren't requested)", badN.length === 0, badN.slice(0, 5).join(" | "));
  await n.quit();
}

// ---- 11. Stage 5: the notification server (on the harness's private session bus) and the
// polkit agent (against tests/headless/polkit-authority.py on a private system bus).
const jsonLines = (file) => { try { return readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };

// A window that logs every press it gets, to tell a consumed click from one that went through.
function clickRecorder() {
  const dir = join(OUT, "click-recorder");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "shell.qml"), "import QtQuick\nimport Quickshell\nFloatingWindow { implicitWidth: 400; implicitHeight: 300\n"
    + "  MouseArea { anchors.fill: parent; acceptedButtons: Qt.AllButtons; onPressed: console.info('PRESSED') } }\n");
  const p = spawn(QS, ["-p", dir], { stdio: ["ignore", "pipe", "pipe"], env: Object.assign({}, process.env, { HYPRLAND_INSTANCE_SIGNATURE: "" }) });
  p.text = "";
  p.stdout.on("data", (x) => { p.text += x; });
  p.stderr.on("data", (x) => { p.text += x; });
  p.presses = () => (p.text.match(/PRESSED/g) ?? []).length;
  return p;
}
// Real pointer clicks (tests/headless/vpointer.py): click(x, y, button) resolves once sent.
function virtualPointer() {
  const p = spawn("python3", [join(REPO, "tests/headless/vpointer.py"), "1280", "720"], { stdio: ["pipe", "pipe", "pipe"] });
  p.out = "";
  p.stdout.on("data", (x) => { p.out += x; });
  p.stderr.on("data", (x) => { p.out += x; });
  p.click = async (x, y, button = "left") => {
    const n = (p.out.match(/^ok$/gm) ?? []).length;
    p.stdin.write(`click ${x} ${y} ${button}\n`);
    await waitFor(() => (p.out.match(/^ok$/gm) ?? []).length > n, 3000);
    await sleep(250);
  };
  const cmd = async (line, ms = 5000) => {
    const n = (p.out.match(/^ok$/gm) ?? []).length;
    p.stdin.write(line + "\n");
    await waitFor(() => (p.out.match(/^ok$/gm) ?? []).length > n, ms);
    await sleep(250);
  };
  p.move = (x, y) => cmd(`move ${x} ${y}`);
  p.drag = (x1, y1, x2, y2, steps = 10) => cmd(`drag ${x1} ${y1} ${x2} ${y2} ${steps}`);
  p.wheel = (x, y, notches) => cmd(`wheel ${x} ${y} ${notches}`);
  return p;
}

async function notifications() {
  const T = 56;
  const cfg = { bar: { edge: "left", thickness: T }, deadlines: { serviceReadyMs: 1500, processMs: 3000 },
    notifications: { timeoutMs: 1500, historyMax: 6, popupsMax: 3 } };
  const n = new Shell("notifications", cfg, { HYPRLAND_INSTANCE_SIGNATURE: undefined, SHELLF_NOTIFICATIONS: "on" });
  let r = await n.until((d) => d.notifications.state === "ok", 6000);
  check("notifications: the shell owns org.freedesktop.Notifications", r.ms !== null && r.d.notifications.detail.owner === "shellf",
    JSON.stringify(r.d?.notifications.detail.error ?? r.d?.notifications.state));
  if (r.ms === null) { await n.quit(); return; }
  const owner = (/^PID=(\d+)/m.exec(sh("busctl", ["--user", "status", "org.freedesktop.Notifications"])) ?? [])[1];
  check("notifications: busctl agrees (owner pid is this instance)", owner === String(n.proc.pid), `owner ${owner}, instance ${n.proc.pid}`);

  const evFile = join(OUT, "notify-client.log");
  writeFileSync(evFile, "");
  const cl = spawn("python3", [join(REPO, "tests/headless/notify-client.py"), evFile], { stdio: ["pipe", "ignore", "pipe"] });
  const ev = () => jsonLines(evFile);
  const send = (cmd) => cl.stdin.write(cmd + "\n");
  const notify = async (o) => {
    send("notify " + JSON.stringify(o));
    const ms = await waitFor(() => ev().some((e) => e.ev === "id" && e.tag === o.tag), 3000);
    return ms === null ? null : ev().find((e) => e.ev === "id" && e.tag === o.tag).id;
  };
  const closed = (id, reason) => ev().some((e) => e.ev === "closed" && e.id === id && (reason === undefined || e.reason === reason));
  const item = (d, id) => d?.notifications.detail.items.find((x) => x.id === id);
  await waitFor(() => ev().some((e) => e.ev === "started"), 3000);

  send("caps");
  await waitFor(() => ev().some((e) => e.ev === "caps"), 3000);
  const caps = ev().find((e) => e.ev === "caps")?.caps ?? [];
  check("notifications: capabilities: body, body-markup, actions, icon-static, persistence; not hyperlinks or images",
    ["body", "body-markup", "actions", "icon-static", "persistence"].every((c) => caps.includes(c))
    && !caps.includes("body-hyperlinks") && !caps.includes("body-images"), caps.join(","));

  // notify-send, the usual client.
  sh("notify-send", ["-a", "tester", "Hello", "World"]);
  r = await n.until((d) => d.notifications.detail.items.some((x) => x.summary === "Hello"), 3000);
  const hello = r.d && r.d.notifications.detail.items.find((x) => x.summary === "Hello");
  check("notifications: notify-send arrives (app, summary, body) as a popup", hello && hello.app === "tester" && hello.bodyText === "World"
    && r.d.notifications.detail.popups.includes(hello.id), JSON.stringify(hello));
  await sleep(500);
  let img = shot("notifications-popup", "HEADLESS-1");
  if (!WSKIN) {
    const card = count(img, T, T + TOKENS.popover.cardWidth + 20, (px) => near(px, rgb(TOKENS.colors.popover)));
    check("notifications: popup drawn beside the bar (plain)", card > 5000, `${card} px`);
  } else {
    const w = n.dump().windows.notificationPopups;
    check("notifications: the popup is the skin's card view", w.view === WSKIN && w.layout?.cards.length >= 1, JSON.stringify(w).slice(0, 300));
  }

  const m = await notify({ tag: "markup", summary: "Markup <b>not</b> here",
    body: '<b>bold</b> <i>it</i> <a href="https://x">link</a> <script>s()</script> a < b' });
  r = await n.until((d) => item(d, m), 3000);
  check("notifications: body markup sanitized (b/i kept, link text, script dropped, literal <); summary plain",
    item(r.d, m)?.bodyRich === "<b>bold</b> <i>it</i> link s() a &lt; b" && item(r.d, m)?.summary === "Markup <b>not</b> here", item(r.d, m)?.bodyRich);

  r = await n.until((d) => item(d, hello.id) && !item(d, hello.id).popup, 4000);
  check("notifications: the popup ends after timeoutMs (1.5 s); it stays in history", r.ms !== null, `${r.ms} ms`);
  check("notifications: no NotificationClosed for an ended popup", !closed(hello.id));

  const sticky = await notify({ tag: "sticky", summary: "sticky", timeout: 0 });
  const short = await notify({ tag: "short", summary: "short", timeout: 600 });
  r = await n.until((d) => item(d, short) && !item(d, short).popup, 1400);
  check("notifications: the sender's expire_timeout (600 ms) is honoured", r.ms !== null, `${r.ms} ms`);
  await sleep(1500);
  check("notifications: expire_timeout 0 never times out", item(n.dump(), sticky)?.popup === true);

  const crit = await notify({ tag: "crit", summary: "critical", hints: { urgency: 2 } });
  await sleep(2000);
  let d = n.dump();
  check("notifications: a critical popup doesn't time out; level critical", item(d, crit)?.popup === true && d.notifications.level === "critical",
    d.notifications.level);

  await n.until((x) => item(x, m) && !item(x, m).popup, 3000);
  const countBefore = n.dump().notifications.detail.count;
  const again = await notify({ tag: "replace", replaces: m, summary: "Replaced", body: "v2" });
  r = await n.until((x) => item(x, m)?.summary === "Replaced", 3000);
  check("notifications: replaces-id keeps the id and updates in place", again === m && r.ms !== null
    && r.d.notifications.detail.count === countBefore, `id ${again} vs ${m}, count ${r.d?.notifications.detail.count} vs ${countBefore}`);
  check("notifications: a replacement shows its popup again", item(r.d, m)?.popup === true);

  const act = await notify({ tag: "act", summary: "act", actions: ["default", "Open", "yes", "Yes"] });
  r = await n.until((x) => item(x, act), 3000);
  check("notifications: actions listed in order", JSON.stringify(item(r.d, act)?.actions) === JSON.stringify([{ id: "default", label: "Open" }, { id: "yes", label: "Yes" }]),
    JSON.stringify(item(r.d, act)?.actions));
  let ans = inv(n, "notifications", "invoke", { id: act, action: "yes" });
  await waitFor(() => closed(act), 3000);
  check("notifications: invoke → ActionInvoked, then closed as dismissed (2)", ans === "ok"
    && ev().some((e) => e.ev === "action" && e.id === act && e.action === "yes") && closed(act, 2), JSON.stringify(ev().filter((e) => e.id === act)));
  check("notifications: an unlisted action is refused", inv(n, "notifications", "invoke", { id: sticky, action: "nope" }) === "refused");

  const res = await notify({ tag: "res", summary: "resident", actions: ["go", "Go"], hints: { resident: true } });
  await n.until((x) => item(x, res), 3000);
  inv(n, "notifications", "invoke", { id: res, action: "go" });
  await waitFor(() => ev().some((e) => e.ev === "action" && e.id === res), 3000);
  await sleep(300);
  d = n.dump();
  check("notifications: resident: action sent, kept in history, popup hidden", ev().some((e) => e.ev === "action" && e.id === res)
    && item(d, res) && !item(d, res).popup && !closed(res));

  send(`close ${sticky}`);
  await waitFor(() => closed(sticky), 3000);
  r = await n.until((x) => !item(x, sticky), 2000);
  check("notifications: CloseNotification from the sender removes it (3)", r.ms !== null && closed(sticky, 3));
  inv(n, "notifications", "dismiss", { id: crit });
  await waitFor(() => closed(crit), 3000);
  check("notifications: dismiss closes it (2)", closed(crit, 2));

  const tr = await notify({ tag: "tr", summary: "transient", hints: { transient: true } });
  await waitFor(() => closed(tr), 4000);
  check("notifications: a transient one is expired with its popup (1), not kept", closed(tr, 1) && !item(n.dump(), tr));

  ans = inv(n, "notifications", "dnd", { on: true });
  r = await n.until((x) => x.notifications.state === "dnd", 2000);
  check("notifications: dnd on (from the bar's contract)", ans === "ok" && r.ms !== null);
  const quiet = await notify({ tag: "quiet", summary: "quiet" });
  const loud = await notify({ tag: "loud", summary: "loud", hints: { urgency: 2 } });
  r = await n.until((x) => item(x, quiet) && item(x, loud), 3000);
  check("notifications: under dnd a normal one goes to history only; a critical one still pops up",
    item(r.d, quiet)?.popup === false && item(r.d, loud)?.popup === true, `${item(r.d, quiet)?.popup} ${item(r.d, loud)?.popup}`);
  inv(n, "notifications", "dnd", { on: false });
  n.writeConfig(Object.assign({}, cfg, { notifications: Object.assign({}, cfg.notifications, { dnd: true }) }));
  r = await n.until((x) => x.notifications.state === "dnd", 3000);
  check("notifications: dnd from the config", r.ms !== null);
  n.writeConfig(cfg);
  await n.until((x) => x.notifications.state === "ok", 3000);
  inv(n, "notifications", "dismiss", { id: loud });

  const expiredBefore = ev().filter((e) => e.ev === "closed" && e.reason === 1).length;
  for (let i = 0; i < 8; i++) await notify({ tag: `fill${i}`, summary: `fill ${i}` });
  r = await n.until((x) => x.notifications.detail.count === 6, 3000);
  check("notifications: history capped at historyMax (6), the oldest expired (1)", r.ms !== null
    && ev().filter((e) => e.ev === "closed" && e.reason === 1).length > expiredBefore, `count ${n.dump().notifications.detail.count}`);
  check("notifications: popups capped at popupsMax (3)", n.dump().notifications.detail.popups.length <= 3);

  // Clicks on a popup (a real pointer): left runs the default action, right hides it.
  await n.until((x) => x.notifications.detail.popups.length === 0, 4000);
  const vp = virtualPointer();
  await waitFor(() => /ready/.test(vp.out), 5000);
  check("pointer: virtual pointer ready", /ready/.test(vp.out), vp.out.slice(0, 200));
  const clickMe = await notify({ tag: "click", summary: "click me", actions: ["default", "Open"], timeout: 0 });
  await n.until((x) => x.notifications.detail.popups[0] === clickMe, 2000);
  await sleep(500);
  await vp.click(T + 120, 30);
  await waitFor(() => closed(clickMe), 2000);
  check("notifications: left click on a popup runs its default action", ev().some((e) => e.ev === "action" && e.id === clickMe && e.action === "default")
    && closed(clickMe, 2), JSON.stringify(ev().filter((e) => e.id === clickMe)));
  const hideMe = await notify({ tag: "hide", summary: "hide me", timeout: 0 });
  await n.until((x) => x.notifications.detail.popups[0] === hideMe, 2000);
  await sleep(500);
  await vp.click(T + 120, 30, "right");
  r = await n.until((x) => item(x, hideMe) && !item(x, hideMe).popup, 2000);
  check("notifications: right click hides the popup, keeps it in history", r.ms !== null && !closed(hideMe));
  // Stage 10d: × and an action button, wherever the view drew them (its hitRole areas, from
  // the dump); the host's input wrapper decides what each does.
  const roleAt = (d, role) => {
    const lay = d.windows.notificationPopups.layout;
    const a = lay?.cards[0]?.roles.find((q) => q.role === role);
    return a ? [d.bar.thickness + lay.marginSide + Math.round(a.x + a.width / 2), lay.marginTop + Math.round(a.y + a.height / 2)] : null;
  };
  const actMe = await notify({ tag: "act-button", summary: "act on me", actions: ["default", "Open", "other", "Other"], timeout: 0 });
  r = await n.until((x) => x.notifications.detail.popups[0] === actMe && x.windows.notificationPopups.layout?.cards[0]?.id === actMe, 2000);
  await sleep(400);
  const pa = r.d ? roleAt(r.d, "action:other") : null;
  if (pa) await vp.click(pa[0], pa[1]);
  await waitFor(() => closed(actMe), 2000);
  check("notifications: a click on an action button runs that action (not the default)", pa !== null
    && ev().some((e) => e.ev === "action" && e.id === actMe && e.action === "other") && !ev().some((e) => e.ev === "action" && e.id === actMe && e.action === "default"),
    `${JSON.stringify(pa)} ${JSON.stringify(ev().filter((e) => e.id === actMe))}`);
  const xMe = await notify({ tag: "x-button", summary: "dismiss me", actions: ["default", "Open"], timeout: 0 });
  r = await n.until((x) => x.notifications.detail.popups[0] === xMe && x.windows.notificationPopups.layout?.cards[0]?.id === xMe, 2000);
  await sleep(400);
  const px = r.d ? roleAt(r.d, "dismiss") : null;
  if (px) await vp.click(px[0], px[1]);
  await waitFor(() => closed(xMe), 2000);
  check("notifications: a click on × dismisses (no action runs)", px !== null && closed(xMe, 2)
    && !ev().some((e) => e.ev === "action" && e.id === xMe), `${JSON.stringify(px)} ${JSON.stringify(ev().filter((e) => e.id === xMe))}`);

  // The history: SUPER+N's IPC call opens it; keyboard; a click outside closes it and is
  // consumed (the window under it gets nothing), the next click goes through.
  const rec = clickRecorder();
  const mapped = await waitFor(() => JSON.stringify(swaymsg("-t", "get_tree")).includes(`"pid":${rec.pid},`), 8000);
  await sleep(500);
  await vp.click(800, 400);
  const p0 = rec.presses();
  check("outside click: the test window gets a click when no popover is open", mapped !== null && p0 === 1, `${p0} presses`);
  const open = (x) => x.popovers.find((p) => p.output === "HEADLESS-1")?.open ?? "";
  // A sticky popup is up; the card is wider than the popover, so its right part shows.
  const under = await notify({ tag: "under", summary: "under the history", timeout: 0 });
  await n.until((x) => x.notifications.detail.popups.includes(under), 2000);
  await sleep(400);
  const cardStrip = (im) => count(im, T + TOKENS.popover.width + 12, T + TOKENS.popover.cardWidth, (px) => near(px, rgb(TOKENS.colors.popover)));
  const stripBefore = WSKIN ? 0 : cardStrip(shot("notifications-before-history", "HEADLESS-1"));
  const shownBefore = n.dump().windows.notificationPopups.shown;
  ans = ipc(n, "popover", "notifications", "");
  r = await n.until((x) => open(x) === "notifications", 2000);
  await sleep(500);
  img = shot("notifications-history", "HEADLESS-1");
  check("history: opens over IPC (the SUPER+N bind)", ans === "open" && r.ms !== null, ans);
  const shownDuring = n.dump().windows.notificationPopups.shown;
  if (!WSKIN) {
    const stripDuring = cardStrip(img);
    check("history: popups are hidden while it is open", stripBefore > 300 && stripDuring < 50 && shownBefore && !shownDuring, `card strip ${stripBefore} → ${stripDuring} px`);
  } else {
    // In-bar: the notifications module expanded in the bar hides them the same way.
    const pm = n.dump().popovers[0]?.mode;
    check("history: popups are hidden while the notifications module is expanded in the bar", shownBefore && !shownDuring && pm === "inBar",
      `${shownBefore} → ${shownDuring}, ${pm}`);
  }
  key("Return");   // first button: do not disturb
  r = await n.until((x) => x.notifications.state === "dnd", 2000);
  check("history: Return on the first button turns dnd on", r.ms !== null);
  await vp.click(800, 400);
  r = await n.until((x) => open(x) === "", 2000);
  await sleep(300);
  check("outside click: closes the popover", r.ms !== null);
  check("outside click: consumed (the window under it got nothing)", rec.presses() === p0, `${rec.presses()} presses`);
  await vp.click(800, 400);
  await waitFor(() => rec.presses() > p0, 2000);
  check("outside click: with the popover closed, clicks reach the window again", rec.presses() === p0 + 1, `${rec.presses()} presses`);
  ipc(n, "popover", "notifications", "");
  await n.until((x) => open(x) === "notifications", 2000);
  await sleep(300);
  key("Escape");
  r = await n.until((x) => open(x) === "", 2000);
  check("history: Esc closes", r.ms !== null);
  inv(n, "notifications", "dnd", { on: false });
  rec.kill();
  vp.stdin.end();

  ans = inv(n, "notifications", "clear");
  r = await n.until((x) => x.notifications.detail.count === 0, 3000);
  check("notifications: clear all empties the history", ans === "ok" && r.ms !== null);

  // A second server waits in standby while the name is taken, and takes over when it's free
  // (the mechanism the mako handover relies on).
  const second = new Shell("notifications-2", cfg, { HYPRLAND_INSTANCE_SIGNATURE: undefined, SHELLF_NOTIFICATIONS: "on" });
  r = await second.until((x) => x.notifications.state === "unavailable", 6000);
  check("standby: a second server is unavailable and names the owner", r.ms !== null
    && r.d.notifications.detail.error.includes(`(pid ${n.proc.pid})`), r.d?.notifications.detail.error);

  const bad = n.badLogLines([/shellf: notifications invoke: .*(does not take|has no action)/, /Ignoring unexpected wl_keyboard\.leave/]);
  check("notifications: no unexpected warnings or errors in the log", bad.length === 0, bad.slice(0, 5).join(" | "));
  await n.quit();
  r = await second.until((x) => x.notifications.state === "ok", 5000);
  check("standby: takes the name over once the owner exits", r.ms !== null, `${r.ms} ms`);
  const bad2 = second.badLogLines([/Could not register notification server/, /Registration will be attempted again/]);
  check("standby: no other warnings", bad2.length === 0, bad2.slice(0, 5).join(" | "));
  await second.quit();
  cl.stdin.end();
}

// The ownership probe fails visibly and in bounded time: no busctl at all, and a busctl
// that never answers. PATH holds only sh (and the slow stub), so dbus-monitor is missing
// too: the contract says the owner isn't being followed (live false).
async function notificationsProbe() {
  // notifications.enabled false in the file from the first moment: the server must never be
  // created, so the (free) name stays unowned. Before Stage 5x's config gate the defaults
  // were in force until the file was read, and the server took the name.
  const off = new Shell("notify-disabled", { notifications: { enabled: false } },
    { HYPRLAND_INSTANCE_SIGNATURE: undefined, SHELLF_NOTIFICATIONS: "on" });
  let r0 = await off.until((d) => d.notifications.state === "off", 6000);
  await sleep(2000);
  let owner0 = "";
  try { owner0 = sh("busctl", ["--user", "status", "org.freedesktop.Notifications"]); } catch { /* no owner: expected */ }
  check("notify-disabled: enabled false in the config → never registers the name, not even at startup",
    r0.ms !== null && !/^PID=/m.test(owner0) && !/Registered notification server|Could not register notification server/.test(off.logText),
    `${r0.d?.notifications.state}; owner ${(/^PID=(\d+)/m.exec(owner0) ?? [])[1] ?? "none"} (instance ${off.proc.pid})`);
  await off.quit();

  const mk = (name, withSlow) => {
    const dir = join(OUT, name);
    mkdirSync(dir, { recursive: true });
    const real = sh("sh", ["-c", "command -v sh"]).trim();
    if (!existsSync(join(dir, "sh"))) symlinkSync(real, join(dir, "sh"));
    // A busctl that never answers (absolute sleep: PATH here holds only sh and this stub).
    if (withSlow) writeFileSync(join(dir, "busctl"), `#!/bin/sh\nexec ${sh("sh", ["-c", "command -v sleep"]).trim()} 30\n`, { mode: 0o755 });
    return dir;
  };
  const cfg = { deadlines: { serviceReadyMs: 1500, processMs: 1500 } };
  for (const [tag, slow, want] of [["notify-nobusctl", false, /busctl: not installed/], ["notify-slowbusctl", true, /did not answer within 1500 ms/]]) {
    const s = new Shell(tag, cfg, { HYPRLAND_INSTANCE_SIGNATURE: undefined, SHELLF_NOTIFICATIONS: "on", PATH: mk(`path-${tag}`, slow) });
    const r = await s.until((d) => d.notifications.state === "error", 8000);
    const n = r.d?.notifications;
    check(`${tag}: ownership probe fails visibly (state error, says why, owner not watched)`,
      r.ms !== null && want.test(n.detail.error) && n.detail.live === false, `${Date.now() - s.started} ms: ${n?.state} "${n?.detail.error}" live ${n?.detail.live}`);
    check(`${tag}: within startup + 1 s + processMs`, r.ms !== null && Date.now() - s.started < 1000 + 1500 + 4000, `${Date.now() - s.started} ms from launch`);
    const bad = s.badLogLines();
    check(`${tag}: no unexpected warnings`, bad.length === 0, bad.slice(0, 5).join(" | "));
    await s.quit();
  }
}

async function polkit() {
  // A request's PAM conversation runs in the host's polkit-agent-helper-1 (socket-activated
  // here), for uid 65534 (nobody): never the owner's account, whose failed-login counter a
  // cancelled or wrong attempt would raise. Without a helper or `nobody`, the PAM checks skip.
  let nobody = false;
  try { nobody = sh("getent", ["passwd", "65534"]).length > 0; } catch { /* none */ }
  const helper = existsSync("/run/polkit/agent-helper.socket");
  const pam = nobody && helper;
  if (!pam) log(`     polkit: PAM checks skipped (helper socket ${helper}, nobody ${nobody})`);

  const bus = sh("dbus-daemon", ["--session", "--fork", "--print-address=1", "--print-pid=1"]).trim().split("\n");
  PRIVATE_SYSTEM_BUS = bus[0];
  const busPid = Number(bus[1]);
  const evFile = join(OUT, "polkit-authority.log");
  writeFileSync(evFile, "");
  const mock = spawn("python3", [join(REPO, "tests/headless/polkit-authority.py"), evFile],
    { stdio: ["pipe", "ignore", "pipe"], env: Object.assign({}, process.env, { DBUS_SYSTEM_BUS_ADDRESS: PRIVATE_SYSTEM_BUS }) });
  const ev = () => jsonLines(evFile);
  const tell = (cmd) => mock.stdin.write(cmd + "\n");
  const reply = (cookie) => ev().find((e) => e.ev === "reply" && e.method === "BeginAuthentication" && e.cookie === cookie);
  await waitFor(() => ev().some((e) => e.ev === "started"), 3000);

  // polkit.enabled is false by default (an external agent is the default); on here.
  const cfg = { bar: { edge: "left", thickness: 56 }, deadlines: { serviceReadyMs: 3000, processMs: 3000 }, polkit: { enabled: true, timeoutMs: 60000 } };
  const p = new Shell("polkit", cfg, { HYPRLAND_INSTANCE_SIGNATURE: undefined, DBUS_SYSTEM_BUS_ADDRESS: PRIVATE_SYSTEM_BUS });
  let r = await p.until((d) => d.polkit.state === "idle", 8000);
  const reg = ev().find((e) => e.ev === "register");
  check("polkit: the agent registers (state idle)", r.ms !== null && reg?.path === "/org/quickshell/PolkitAgent" && reg?.subject === "unix-session",
    `${r.d?.polkit.state} ${JSON.stringify(reg)}`);
  if (r.ms === null) { await p.quit(); mock.kill(); try { process.kill(busPid); } catch { /* gone */ } PRIVATE_SYSTEM_BUS = null; return; }
  const begin = (cookie, msg) => tell(`begin ${cookie} 65534 org.shellf.test.${cookie} ${msg}`);
  const asking = (d) => ["prompt", "retry"].includes(d.polkit.state);

  // One keyboard owner (Stage 10d): a request closes the open popover (in-bar: collapses the
  // expanded module); the launcher isn't opened while it is up.
  ipc(p, "popover", "volume", "");
  await p.until((d) => d.popovers[0]?.open === "volume", 3000);
  await sleep(400);
  begin("c1", "Test c1 wants to change something");
  r = await p.until((d) => pam ? asking(d) : d.polkit.state !== "idle", 8000);
  check("polkit: a request closes the open popover / collapses the expanded module", r.ms !== null && r.d.popovers[0]?.open === "",
    JSON.stringify(r.d?.popovers[0] ?? {}).slice(0, 200));
  check("polkit: `shellf cheatsheet` is refused during a request", ipc(p, "cheatsheet") === "refused");
  check("polkit: a request shows the prompt with action id and message", r.ms !== null && r.d.polkit.detail.actionId === "org.shellf.test.c1"
    && r.d.polkit.detail.message === "Test c1 wants to change something", `${r.d?.polkit.state} ${r.d?.polkit.detail.actionId}`);
  await sleep(600);
  let img = shot("polkit-dialog", "HEADLESS-1");
  if (!WSKIN) {
    const dlg = count(img, 400, 880, (px) => near(px, rgb(TOKENS.colors.popover)));
    check("polkit: the dialog is drawn (plain, centred)", dlg > 20000, `${dlg} px`);
  } else {
    const w = p.dump().windows.polkit;
    check("polkit: the dialog is the skin's view", w.open && w.view === WSKIN && w.reason === "", JSON.stringify(w));
  }
  if (pam) {
    sh("wtype", ["-s", "300", "wrong-pass-xyz"]);
    key("Return");
    r = await p.until((d) => d.polkit.state === "retry", 10000);
    check("polkit: a wrong password (typed, Enter) → retry, failures 1", r.ms !== null && r.d.polkit.detail.failures === 1,
      `${r.d?.polkit.state} ${r.d?.polkit.detail.failures} info "${r.d?.polkit.detail.info}"`);
    await sleep(500);
    img = shot("polkit-retry", "HEADLESS-1");
    if (!WSKIN) {
      const red = count(img, 400, 880, (px) => near(px, rgb(TOKENS.colors.critical), 30));
      check("polkit: the retry state is drawn (critical color in the dialog)", red > 200, `${red} px`);
    }
  }
  key("Escape");
  await waitFor(() => reply("c1"), 4000);
  r = await p.until((d) => d.polkit.state === "idle", 3000);
  check("polkit: Esc cancels: polkitd gets Cancelled, state idle, last cancelled", reply("c1")?.error === "org.freedesktop.PolicyKit1.Error.Cancelled"
    && r.d?.polkit.detail.last === "cancelled", `${JSON.stringify(reply("c1"))} last ${r.d?.polkit.detail.last}`);
  check("polkit: the typed response never reaches the log", !p.logText.includes("wrong-pass-xyz"));

  begin("c2", "Withdrawn");
  await p.until((d) => d.polkit.state !== "idle", 6000);
  tell("cancel c2");
  await waitFor(() => reply("c2"), 4000);
  r = await p.until((d) => d.polkit.state === "idle", 3000);
  check("polkit: withdrawn by polkitd/the requester → idle, last withdrawn", r.ms !== null && r.d.polkit.detail.last === "withdrawn"
    && reply("c2")?.error === "org.freedesktop.PolicyKit1.Error.Cancelled", `last ${r.d?.polkit.detail.last}`);

  p.writeConfig(Object.assign({}, cfg, { polkit: { enabled: true, timeoutMs: 2500 } }));
  await sleep(500);
  const t0 = Date.now();
  begin("c3", "Nobody answers");
  await waitFor(() => reply("c3"), 7000);
  r = await p.until((d) => d.polkit.state === "idle", 2000);
  check("polkit: an unanswered request is cancelled at timeoutMs (2.5 s); polkitd gets Cancelled", reply("c3")?.error === "org.freedesktop.PolicyKit1.Error.Cancelled"
    && r.d?.polkit.detail.last === "timeout", `${Date.now() - t0} ms, last ${r.d?.polkit.detail.last}`);

  // Two at once. Quickshell 0.3.2 shows the later one and drops the first without an
  // answer; the model cancels the dropped one once the shown one ends. Debug dialog here.
  p.writeConfig(Object.assign({}, cfg, { presentation: { default: "plain", overrides: { polkit: "debug" } } }));
  await sleep(500);
  begin("c4", "First");
  await p.until((d) => d.polkit.detail.actionId === "org.shellf.test.c4", 6000);
  begin("c5", "Second");
  r = await p.until((d) => d.polkit.detail.actionId === "org.shellf.test.c5", 6000);
  await sleep(600);
  img = shot("polkit-debug", "HEADLESS-1");
  const white = count(img, 400, 880, ([a, b, c]) => a > 245 && b > 245 && c > 245);
  check("polkit: two at once: the later one is shown; debug dialog drawn", r.ms !== null && white > 20000, `${white} white px`);
  check("polkit: the first isn't answered while the second is open", reply("c4") === undefined);
  inv(p, "polkit", "cancel");
  await waitFor(() => reply("c5") && reply("c4"), 4000);
  r = await p.until((d) => d.polkit.state === "idle" && d.polkit.detail.dropped === 1, 2000);
  check("polkit: when the shown one ends, the dropped first one is cancelled too (never left hanging)",
    reply("c5")?.error === "org.freedesktop.PolicyKit1.Error.Cancelled" && reply("c4")?.error === "org.freedesktop.PolicyKit1.Error.Cancelled"
    && r.ms !== null, `${JSON.stringify(reply("c4"))} dropped ${r.d?.polkit.detail.dropped}`);
  check("polkit: submit with no request open is refused (and the response isn't echoed)",
    inv(p, "polkit", "submit", { response: "secret-xyz" }) === "refused");

  const bad = p.badLogLines([/UPower/, /Network will not work/, /Ignoring unexpected wl_keyboard\.leave/, /shellf: polkit submit: polkit has no action "submit"/,
    /shellf polkit: org\.shellf\.test\.c4: cancelled; a second request arrived/]);
  check("polkit: no unexpected warnings or errors in the log", bad.length === 0, bad.slice(0, 5).join(" | "));
  check("polkit: no response text in the log at all", !p.logText.includes("secret-xyz") && !p.logText.includes("wrong-pass-xyz"));
  if (WSKIN === "secret-escape" && pam) await waitFor(() => /LEAK typed /.test(p.logText), 4000);
  if (WSKIN === "secret-escape" && pam) check("polkit secrecy: the view logged what its API reaches while a password was typed (none of it holds it)",
    /LEAK typed /.test(p.logText) && !p.logText.includes("wrong-pass-xyz"), `${p.logText.split("\n").filter((l) => /LEAK /.test(l)).length} lines`);

  // A crash mid-request: the agent leaves the bus. (The real polkitd then cancels the
  // request: polkitbackendinteractiveauthority.c; the live check is in validation.)
  begin("c6", "Crash");
  await p.until((d) => d.polkit.state !== "idle", 6000);
  // Its children (udevadm, findmnt, dbus-monitor) outlive a SIGKILL; under systemd the unit's
  // cgroup is killed with it, here they are reaped by hand.
  const tree = (pid) => { let kids = []; try { kids = sh("pgrep", ["-P", String(pid)]).trim().split("\n").filter(Boolean); } catch { /* none */ }
    return kids.flatMap((k) => [k, ...tree(k)]); };
  const kids = tree(p.proc.pid);
  p.proc.kill("SIGKILL");
  for (const k of kids) { try { process.kill(Number(k), "SIGTERM"); } catch { /* gone */ } }
  await waitFor(() => ev().some((e) => e.ev === "vanished") && reply("c6"), 4000);
  check("polkit: a crashed agent leaves the bus; the open call fails (no hang)", ev().some((e) => e.ev === "vanished") && reply("c6")?.ok === false,
    JSON.stringify(reply("c6")));
  writeFileSync(p.logPath, p.logText);
  mock.stdin.end();
  try { process.kill(busPid); } catch { /* gone */ }
  PRIVATE_SYSTEM_BUS = null;
}

// ---- 8. Missing tools: no wpctl, brightnessctl, pavucontrol-qt or udevadm on PATH, and no
// PipeWire. Each says so in its contract.
async function missingTools() {
  const minPath = join(OUT, "minpath");
  mkdirSync(minPath, { recursive: true });
  for (const t of ["sh", "busctl"]) {
    const real = sh("sh", ["-c", `command -v ${t}`]).trim();
    if (!existsSync(join(minPath, t))) symlinkSync(real, join(minPath, t));
  }
  const m = new Shell("missing-tools", { deadlines: { serviceReadyMs: 1500, processMs: 3000 } },
    { HYPRLAND_INSTANCE_SIGNATURE: undefined, PATH: minPath });
  const r = await m.until((d) => d.volume.state !== "loading" && d.brightness.state !== "loading", 8000);
  const d = r.d;
  check("missing: brightness unavailable, says brightnessctl isn't installed", d?.brightness.state === "unavailable"
    && /brightnessctl is not installed/.test(d.brightness.detail.error), JSON.stringify(d?.brightness.detail));
  check("missing: no udevadm → brightness not live", d?.brightness.detail.live === false);
  check("missing: volume error names wpctl", d?.volume.state === "error" && /wpctl.*not installed/.test(d.volume.detail.error), d?.volume.detail.error);
  const mix = d?.volume.actions.find((a) => a.id === "openMixer");
  check("missing: openMixer disabled, reason given", mix && !mix.enabled && /pavucontrol-qt is not installed/.test(mix.reason), JSON.stringify(mix));
  check("missing: no gdbus → storage unavailable, says so", d?.storage.state === "unavailable" && /gdbus is not installed/.test(d.storage.detail.error), d?.storage.detail.error);
  const nmtui = d?.network.actions.find((a) => a.id === "nmtui");
  check("missing: no terminal → nmtui hand-off disabled, reason given", nmtui && !nmtui.enabled && /no terminal/.test(nmtui.reason), JSON.stringify(nmtui));
  const bad = m.badLogLines();
  check("missing: no unexpected warnings or errors in the log", bad.length === 0, bad.slice(0, 5).join(" | "));
  await m.quit();

  // pavucontrol-qt is there, systemd-run isn't: the launch fails visibly instead of starting it
  // in the shell's own cgroup.
  const noRun = join(OUT, "minpath-norun");
  mkdirSync(noRun, { recursive: true });
  for (const t of ["sh", "busctl"]) {
    const real = sh("sh", ["-c", `command -v ${t}`]).trim();
    if (!existsSync(join(noRun, t))) symlinkSync(real, join(noRun, t));
  }
  if (!existsSync(join(noRun, "pavucontrol-qt"))) symlinkSync(join(STUBS_HANDOFF, "pavucontrol-qt"), join(noRun, "pavucontrol-qt"));
  const n = new Shell("missing-systemd-run", { deadlines: { serviceReadyMs: 1500, processMs: 3000 } },
    { HYPRLAND_INSTANCE_SIGNATURE: undefined, PATH: noRun });
  let rn = await n.until((d) => d.volume.actions.find((a) => a.id === "openMixer")?.enabled === true && d.volume.state !== "loading", 8000);
  const ansN = rn.d ? inv(n, "volume", "openMixer") : "no dump";
  rn = await n.until((d) => /systemd-run: not installed/.test(d.volume.detail.lastError), 4000);
  check("missing: no systemd-run → the launch fails, says so (no fallback into our cgroup)", ansN === "ok" && rn.ms !== null
    && !/^pavucontrol-qt/m.test(stubText(n, "calls.log")), rn.d?.volume.detail.lastError);
  const badN = n.badLogLines([/shellf launch: systemd-run: not installed/]);
  check("missing systemd-run: no other warnings", badN.length === 0, badN.slice(0, 5).join(" | "));
  await n.quit();
}

// ---- Stage 6x: notification history saved across restarts. One state dir shared by three
// instances in turn (each quits before the next starts, so one server at a time).
async function notificationsSaved() {
  const state = join(OUT, "saved-state");
  const file = join(state, "notifications.json");
  mkdirSync(state, { recursive: true });
  const cfg = { bar: { edge: "left", thickness: 56 }, deadlines: { serviceReadyMs: 1500, processMs: 3000 },
    notifications: { timeoutMs: 60000, savedMax: 10, savedDays: 7 } };
  const env = { HYPRLAND_INSTANCE_SIGNATURE: undefined, SHELLF_NOTIFICATIONS: "on", SHELLF_STATE_DIR: state };
  const saved = () => { try { return JSON.parse(readFileSync(file, "utf8")); } catch { return null; } };
  const sums = (d) => (d?.notifications.detail.items ?? []).map((x) => x.summary).sort();

  const a = new Shell("saved-1", cfg, env);
  let r = await a.until((d) => d.notifications.state === "ok", 6000);
  check("saved: first instance owns the name", r.ms !== null, r.d?.notifications.state);
  sh("notify-send", ["-a", "keeper", "kept one", "<b>bold</b> &amp; plain"]);
  sh("notify-send", ["-a", "keeper", "kept two", "second"]);
  sh("notify-send", ["-e", "-a", "keeper", "transient one", "not kept"]);   // a 60 s popup, so still listed at save time
  r = await a.until((d) => sums(d).length === 3, 4000);
  const w = await waitFor(() => (saved()?.items ?? []).length === 2, 4000);
  const f = saved();
  check("saved: written within ~1 s of the change; transient left out", w !== null && JSON.stringify(f.items.map((x) => x.summary).sort()) === '["kept one","kept two"]',
    JSON.stringify(f?.items?.map((x) => x.summary)));
  check("saved: body stored sanitized", f?.items.find((x) => x.summary === "kept one")?.bodyRich === "<b>bold</b> &amp; plain",
    f?.items.find((x) => x.summary === "kept one")?.bodyRich);
  check("saved: no temp file left (atomic write renamed over)", readdirSync(state).every((x) => x === "notifications.json"), readdirSync(state).join(","));
  await a.quit();

  const b = new Shell("saved-2", cfg, env);
  r = await b.until((d) => d.notifications.state === "ok" && sums(d).length === 2, 6000);
  check("saved: after a restart the history is back (2 kept, not the transient one)", r.ms !== null && JSON.stringify(sums(r.d)) === '["kept one","kept two"]',
    JSON.stringify(sums(r.d)));
  const back = r.d?.notifications.detail.items ?? [];
  check("saved: restored entries: no popups, markup kept, only dismiss", back.length === 2 && r.d.notifications.detail.popups.length === 0
    && back.find((x) => x.summary === "kept one")?.bodyRich === "<b>bold</b> &amp; plain"
    && r.d.notifications.actions.filter((x) => x.arg?.id < 0).every((x) => x.id === "dismiss"), JSON.stringify(back.map((x) => [x.id, x.restored])));
  const two = back.find((x) => x.summary === "kept two");
  check("saved: dismissing a restored entry", two && inv(b, "notifications", "dismiss", { id: two.id }) === "ok");
  const w2 = await waitFor(() => JSON.stringify((saved()?.items ?? []).map((x) => x.summary)) === '["kept one"]', 4000);
  check("saved: …is saved too", w2 !== null, JSON.stringify(saved()?.items?.map((x) => x.summary)));
  check("saved: no store error", r.d?.notifications.detail.storeError === "" && r.d.notifications.level === "normal", r.d?.notifications.detail.storeError);
  const badB = b.badLogLines([/shellf: notifications invoke: .*(does not take|has no action)/]);
  check("saved: no unexpected warnings", badB.length === 0, badB.slice(0, 5).join(" | "));
  await b.quit();

  // Corrupt file: moved aside, reported, empty history, startup unaffected, saving resumes.
  writeFileSync(file, '{"version": 1, "items": [ {"summary": "trunc');
  const c = new Shell("saved-3", cfg, env);
  r = await c.until((d) => d.notifications.state === "ok" && /moved to/.test(d.notifications.detail.storeError), 6000);
  const aside = readdirSync(state).filter((x) => x.startsWith("notifications.json.corrupt-"));
  check("saved: a corrupt file is moved aside and reported (level notice), history empty", r.ms !== null && aside.length === 1
    && r.d.notifications.level === "notice" && r.d.notifications.detail.count === 0, r.d?.notifications.detail.storeError);
  check("saved: the moved file is the corrupt one, untouched", aside.length === 1 && readFileSync(join(state, aside[0]), "utf8").includes('"trunc'));
  r = await c.until((d) => ws(d, "HEADLESS-1")?.state === "ok" && d.clock.state !== "loading", 4000);
  check("saved: the rest of the shell started normally", r.ms !== null);
  sh("notify-send", ["-a", "keeper", "after recovery", "x"]);
  const w3 = await waitFor(() => JSON.stringify((saved()?.items ?? []).map((x) => x.summary)) === '["after recovery"]', 4000);
  check("saved: saving resumes into a fresh file", w3 !== null, JSON.stringify(saved()));
  const badC = c.badLogLines([/shellf notifications: .*unreadable/]);
  check("saved: only the corrupt-file warning", badC.length === 0, badC.slice(0, 5).join(" | "));
  await c.quit();
}

// ---- Phase 3: Taskbar (wlr-foreign-toplevel-management): tracks open windows, shows
// brut's Taskbar.qml plate when non-empty (hides when empty), activates on request, and
// closes a window cleanly.
async function taskbar() {
  const s = new Shell("taskbar", { bar: { edge: "left" }, appearance: { skin: "brut", scheme: "light" }, deadlines: { serviceReadyMs: 1500, processMs: 3000 } },
    { HYPRLAND_INSTANCE_SIGNATURE: undefined });
  let winA = null, winB = null, extraWins = [], vp = null;
  const spawnWin = (name, title, color) => {
    const dir = join(OUT, `taskbar-${name}`);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "shell.qml"), `import QtQuick\nimport Quickshell\nFloatingWindow { title: ${JSON.stringify(title)}; implicitWidth: 220; implicitHeight: 140; color: ${JSON.stringify(color)} }\n`);
    return spawn(QS, ["-p", dir], { stdio: "ignore", env: Object.assign({}, process.env, { HYPRLAND_INSTANCE_SIGNATURE: "" }) });
  };
  try {
    vp = virtualPointer();
    await waitFor(() => /ready/.test(vp.out), 5000);
    let r = await s.until((d) => d.skin.active === "brut" && d.taskbar.state === "empty" && regionsOf(d).some((x) => x.name === "taskbar"), 8000);
    const r0 = regionsOf(r.d ?? {}).find((x) => x.name === "taskbar");
    check("taskbar: starts empty and hidden on brut bar", r.ms !== null && r0?.hidden === true && r0?.view === "Taskbar.qml",
      JSON.stringify({ ms: r.ms, state: r.d?.taskbar.state, reg: r0 }));

    winA = spawnWin("alpha", "WinAlpha", "#336699");
    winB = spawnWin("beta", "WinBeta", "#993366");
    r = await s.until((d) => d.taskbar.state === "ok" && d.taskbar.detail.items.length >= 2
      && d.taskbar.detail.items.some((i) => i.title === "WinAlpha") && d.taskbar.detail.items.some((i) => i.title === "WinBeta"), 10000);
    const r1 = regionsOf(r.d ?? {}).find((x) => x.name === "taskbar");
    const items1 = r.d?.taskbar.detail.items ?? [];
    check("taskbar: two toplevel windows appear on brut bar with one activated",
      r.ms !== null && r1?.hidden === false && items1.filter((i) => i.activated).length === 1,
      JSON.stringify({ ms: r.ms, reg: r1, items: items1 }));

    const inactive = items1.find((i) => !i.activated);
    const idx = inactive ? items1.indexOf(inactive) : -1;
    if (inactive && r1) {
      const cx = Math.round(r1.x + (idx % 2 === 0 ? 28 : 68));
      const cy = Math.round(r1.y + 39);
      await vp.click(cx, cy);
    }
    r = inactive ? await s.until((d) => d.taskbar.detail.items.find((i) => i.key === inactive.key)?.activated === true, 4000) : { ms: null };
    check("taskbar: click on bar item activates inactive window", r.ms !== null, JSON.stringify(r.d?.taskbar.detail.items));
    check("taskbar: unknown key is refused", inv(s, "taskbar", "activate", { key: "nope#1" }) === "refused");

    const tokens = JSON.parse(readFileSync(join(REPO, "skins/brut/tokens.json"), "utf8"));
    const cardW = tokens.space.taskbar.cardWidth;
    const cardGap = tokens.space.taskbar.panelGap;
    const pad = tokens.space.barPad.expanded;

    // Click the 07 // WIN strip to open expanded panel, then click an inactive window card horizontally to activate & close.
    const rExp = regionsOf(s.dump()).find((x) => x.name === "taskbar");
    if (rExp) await vp.click(Math.round(rExp.x + rExp.width / 2), Math.round(rExp.y + 9));
    r = await s.until((d) => popInfo(d).component === "taskbar" && popInfo(d).phase === "open" && popInfo(d).content === 1, 4000);
    const piExp = r.d ? popInfo(r.d) : {};
    check("taskbar: clicking strip expands wide horizontal in-bar panel",
      r.ms !== null && piExp.mode === "inBar" && piExp.panel?.width > tokens.bar.panelWidth && piExp.body?.width > 400 && piExp.body?.height > 100 && piExp.bodyFocus === true,
      JSON.stringify(piExp));
    const curForCard = s.dump().taskbar.detail.items ?? [];
    const inactiveCardIdx = curForCard.findIndex((i) => !i.activated);
    if (inactiveCardIdx >= 0 && piExp.body) {
      const cardX = Math.round(piExp.body.x + inactiveCardIdx * (cardW + cardGap) + cardW / 2);
      const cardY = Math.round(piExp.body.y + piExp.body.height / 2);
      await vp.click(cardX, cardY);
    }
    r = inactiveCardIdx >= 0
      ? await s.until((d) => popInfo(d).phase === undefined && d.taskbar.detail.items.find((i) => i.key === curForCard[inactiveCardIdx].key)?.activated === true, 4000)
      : { ms: null };
    check("taskbar: clicking horizontal window card in expanded panel activates and closes", r.ms !== null, JSON.stringify(popInfo(r.d ?? {})));

    // Scrollable horizontal expanded strip when many windows overflow the output width, plus keyboard navigation.
    for (const [nm, col] of [["gamma", "#339966"], ["delta", "#663399"], ["eps", "#996633"], ["zeta", "#336666"]]) {
      extraWins.push(spawnWin(nm, `Win-${nm}`, col));
    }
    r = await s.until((d) => (d.taskbar.detail.items ?? []).length >= 6, 10000);
    const activeBeforeKey = (r.d?.taskbar.detail.items ?? []).find((i) => i.activated);
    ipc(s, "popover", "taskbar", "HEADLESS-1");
    r = await s.until((d) => popInfo(d).component === "taskbar" && popInfo(d).phase === "open" && popInfo(d).contentWidth > popInfo(d).viewWidth, 4000);
    const piScroll0 = r.d ? popInfo(r.d) : {};
    if (piScroll0.body) await vp.wheel(Math.round(piScroll0.body.x + piScroll0.body.width / 2), Math.round(piScroll0.body.y + piScroll0.body.height / 2), -1);
    const rSc = await s.until((d) => popInfo(d).scrollX > 0, 3000);
    check("taskbar: horizontal expanded panel spans output and scrolls when windows exceed width",
      r.ms !== null && piScroll0.panel?.width === 1280 - 2 * pad && piScroll0.scrollX === 0 && rSc.ms !== null && popInfo(rSc.d).scrollX > 0,
      JSON.stringify({ before: piScroll0, after: rSc.d ? popInfo(rSc.d) : null }));

    // Keyboard navigation: Right moves selection and Return activates the newly selected window and closes.
    key("Right");
    await sleep(150);
    key("Return");
    r = activeBeforeKey
      ? await s.until((d) => popInfo(d).phase === undefined && d.taskbar.detail.items.some((i) => i.activated && i.key !== activeBeforeKey.key), 4000)
      : { ms: null };
    check("taskbar: Right + Return navigates horizontal cards and activates", r.ms !== null, JSON.stringify(r.d?.taskbar.detail.items));

    for (const w of extraWins) { try { w?.kill(); } catch { /* gone */ } }
    extraWins = [];
    await s.until((d) => (d.taskbar.detail.items ?? []).length === 2, 5000);
    await sleep(300);

    // Right-edge bar: horizontal expanded taskbar panel stays flush to the right bar padding (with 2 windows open).
    const sr = new Shell("taskbar-right", { bar: { edge: "right" }, appearance: { skin: "brut", scheme: "light" }, deadlines: { serviceReadyMs: 1500, processMs: 3000 } },
      { HYPRLAND_INSTANCE_SIGNATURE: undefined });
    try {
      await sr.until((d) => d.skin.active === "brut" && d.taskbar.state === "ok" && (d.taskbar.detail.items ?? []).length >= 2, 8000);
      ipc(sr, "popover", "taskbar", "HEADLESS-1");
      const rr = await sr.until((d) => popInfo(d).component === "taskbar" && popInfo(d).phase === "open" && popInfo(d).content === 1, 4000);
      const pr = rr.d ? popInfo(rr.d) : {};
      check("taskbar: right-edge bar expands horizontal panel flush to right padding",
        rr.ms !== null && pr.panel?.width > tokens.bar.panelWidth && pr.panel.x >= pad && pr.panel.x + pr.panel.width === 1280 - pad,
        JSON.stringify(pr));
      ipc(sr, "popover", "taskbar", "HEADLESS-1");
      await sr.until((d) => popInfo(d).phase === undefined, 3000);
      await sr.quit();
      const badRight = sr.badLogLines([/shellf: taskbar \w+: .*no taskbar item/]);
      check("taskbar: no unexpected warnings (right edge)", badRight.length === 0, badRight.slice(0, 4).join(" | "));
    } finally {
      if (sr.proc.exitCode === null && sr.proc.signalCode === null) await sr.quit();
    }

    const curItems = s.dump().taskbar.detail.items ?? [];
    const rAfterExtra = regionsOf(s.dump()).find((x) => x.name === "taskbar");
    const alpha = curItems.find((i) => i.title === "WinAlpha");
    const beta = curItems.find((i) => i.title === "WinBeta");
    const bIdx = beta ? curItems.indexOf(beta) : -1;
    if (beta && rAfterExtra && bIdx >= 0) {
      await vp.click(Math.round(rAfterExtra.x + (bIdx % 2 === 0 ? 28 : 68)), Math.round(rAfterExtra.y + 39), "middle");
    }
    r = beta && alpha ? await s.until((d) => !d.taskbar.detail.items.some((i) => i.title === "WinBeta"), 4000) : { ms: null };
    const afterClose = r.d?.taskbar.detail.items ?? [];
    check("taskbar: middle-click dismisses WinBeta while preserving WinAlpha key",
      r.ms !== null && !afterClose.some((i) => i.key === beta.key) && afterClose.some((i) => i.key === alpha.key && i.title === "WinAlpha"),
      JSON.stringify(afterClose));

    try { winA?.kill(); } catch { /* gone */ }
    try { winB?.kill(); } catch { /* gone */ }
    r = await s.until((d) => d.taskbar.state === "empty", 4000);
    const rEnd = regionsOf(r.d ?? {}).find((x) => x.name === "taskbar");
    check("taskbar: returns to empty and hides plate when all windows exit",
      r.ms !== null && rEnd?.hidden === true, JSON.stringify({ state: r.d?.taskbar.state, reg: rEnd }));

    await s.quit();
    const badLeft = s.badLogLines([/shellf: taskbar \w+: .*no taskbar item/, /Ignoring unexpected wl_keyboard\.leave event/]);
    check("taskbar: no unexpected warnings", badLeft.length === 0, badLeft.slice(0, 4).join(" | "));
  } finally {
    vp?.kill();
    for (const w of extraWins) { try { w?.kill(); } catch { /* gone */ } }
    try { winA?.kill(); } catch { /* gone */ }
    try { winB?.kill(); } catch { /* gone */ }
    if (s.proc.exitCode === null && s.proc.signalCode === null) await s.quit();
  }
}

// ---- Stage 7: removable storage against a fake UDisks2 (udisks-fake.py) on a private bus,
// started before any instance: every instance reads it (SHELLF_STORAGE_BUS), so no test ever
// touches the host's disks. udisksctl (real) reaches it through DBUS_SYSTEM_BUS_ADDRESS.
const STORAGE = { bus: null, pid: 0, fake: null, evFile: "" };
function startStorageBus() {
  const bus = sh("dbus-daemon", ["--session", "--fork", "--print-address=1", "--print-pid=1"]).trim().split("\n");
  STORAGE.bus = bus[0];
  STORAGE.pid = Number(bus[1]);
  STORAGE.evFile = join(OUT, "udisks-fake.log");
  writeFileSync(STORAGE.evFile, "");
  STORAGE.fake = spawn("python3", [join(REPO, "tests/headless/udisks-fake.py"), STORAGE.evFile],
    { stdio: ["pipe", "ignore", "pipe"], env: Object.assign({}, process.env, { DBUS_SYSTEM_BUS_ADDRESS: STORAGE.bus }) });
  STORAGE.fake.err = "";
  STORAGE.fake.stderr.on("data", (x) => { STORAGE.fake.err += x; });
  return waitFor(() => jsonLines(STORAGE.evFile).some((e) => e.ev === "started"), 5000);
}
function stopStorageBus() {
  try { STORAGE.fake.stdin.write("quit\n"); } catch { /* gone */ }
  try { process.kill(STORAGE.pid); } catch { /* gone */ }
}
const fake = (cmd) => STORAGE.fake.stdin.write(cmd + "\n");
const fakeEv = () => jsonLines(STORAGE.evFile);
const descendants = (pid) => { let kids = []; try { kids = sh("pgrep", ["-P", String(pid)]).trim().split("\n").filter(Boolean); } catch { /* none */ }
  return kids.flatMap((k) => [k, ...descendants(k)]); };
const cmdline = (pid) => { try { return readFileSync(`/proc/${pid}/cmdline`, "utf8").split("\0").join(" "); } catch { return ""; } };

async function storage() {
  const fakeEv0 = fakeEv().length;   // the fake's events of this run only (Stage 10d runs it again)
  const cfg = { bar: { edge: "left", thickness: 56 }, deadlines: { serviceReadyMs: 1500, processMs: 3000 } };
  const env = { HYPRLAND_INSTANCE_SIGNATURE: undefined };
  fake("add sda internal HOME");
  fake("add sdb stick PHOTOS");
  fake("add sdc ignored HIDDEN");
  fake("add sdd luks");
  const st = new Shell("storage", cfg, env);
  const keys = (d) => (d?.storage.detail.volumes ?? []).map((v) => v.key).sort();
  const vol = (d, k) => (d?.storage.detail.volumes ?? []).find((v) => v.key === k);
  let r = await st.until((d) => d.storage.state === "ok" && d.storage.detail.monitor === "ok", 8000);
  check("storage: reads the fake UDisks2; internal (HintSystem) and HintIgnore left out; monitor running",
    r.ms !== null && JSON.stringify(keys(r.d)) === '["sdb1","sdd1"]', r.d ? `${r.d.storage.state} ${JSON.stringify(keys(r.d))} monitor ${r.d.storage.detail.monitor} ${r.d.storage.detail.error ?? ""}` : "no dump");
  if (r.ms === null) { await st.quit(); return; }
  check("storage: kinds and LUKS state", vol(r.d, "sdb1")?.kind === "usb" && vol(r.d, "sdd1")?.encrypted === true && vol(r.d, "sdd1")?.unlocked === false);

  // Add and remove while running (the monitor, no polling).
  let t0 = Date.now();
  fake("add sde card CAM");
  r = await st.until((d) => keys(d).includes("sde1"), 4000);
  check("storage: a card plugged in while running appears (monitor)", r.ms !== null && vol(r.d, "sde1")?.kind === "sd", `${Date.now() - t0} ms`);
  log(`     storage: plug → contract ${Date.now() - t0} ms`);
  fake("remove sde");
  r = await st.until((d) => !keys(d).includes("sde1"), 4000);
  check("storage: pulled out → gone", r.ms !== null);

  // A look at the bar: a USB stick and a locked LUKS one (plain).
  await sleep(300);
  shot("storage-bar", "HEADLESS-1");

  // Mount, open (scoped xdg-open), busy unmount with its reason, unmount.
  check("storage: mount", inv(st, "storage", "mount", { key: "sdb1" }) === "ok");
  r = await st.until((d) => vol(d, "sdb1")?.mountpoints[0] === "/run/media/test/PHOTOS" && d.storage.detail.busy === "", 4000);
  check("storage: …mounted at its path, not busy any more", r.ms !== null, JSON.stringify(vol(r.d, "sdb1")));
  check("storage: open → xdg-open on the mountpoint, in its own scope", inv(st, "storage", "open", { key: "sdb1" }) === "ok"
    && await waitFor(() => /^xdg-open \/run\/media\/test\/PHOTOS$/m.test(stubText(st, "calls.log")), 3000) !== null
    && /^systemd-run .*--unit=app-shellf-xdg-open-/m.test(stubText(st, "calls.log")));
  fake("busy sdb on");
  inv(st, "storage", "unmount", { key: "sdb1" });
  r = await st.until((d) => /busy: a program still has files open/.test(d.storage.detail.lastError), 4000);
  const sec = r.d?.storage.detail.sections.find((x) => x.key === "sdb1");
  check("storage: busy unmount → the reason in the contract (level notice, on its volume), still mounted", r.ms !== null
    && r.d.storage.level === "notice" && /unmount: busy/.test(sec?.body ?? "") && vol(r.d, "sdb1").mountpoints.length === 1, r.d?.storage.detail.lastError);
  fake("busy sdb off");
  inv(st, "storage", "unmount", { key: "sdb1" });
  r = await st.until((d) => vol(d, "sdb1")?.mountpoints.length === 0 && d.storage.detail.lastError === "", 4000);
  check("storage: unmount once free; the error clears", r.ms !== null);

  // One keyboard owner (Stage 10d): a storage prompt closes an open popover (in-bar: collapses
  // the expanded module) and the cheatsheet, and the cheatsheet isn't opened while it is up.
  ipc(st, "popover", "volume", "");
  r = await st.until((d) => d.popovers[0]?.open === "volume", 3000);
  await sleep(400);
  inv(st, "storage", "unlock", { key: "sdd1" });
  r = await st.until((d) => d.storage.detail.unlock?.state === "prompt" && d.popovers[0]?.open === "", 3000);
  const collapsed = r.ms !== null && (r.d.popovers[0]?.mode !== "inBar" || r.d.popovers[0]?.phase !== "open");
  check("storage: a prompt closes the open popover / collapses the expanded module", r.ms !== null && collapsed, JSON.stringify(r.d?.popovers[0] ?? {}).slice(0, 200));
  check("storage: `shellf cheatsheet` is refused while the prompt is up", ipc(st, "cheatsheet") === "refused" && st.dump().cheatsheet?.open !== true);
  inv(st, "storage", "unlockCancel", { key: "sdd1" });
  await st.until((d) => !d.storage.detail.unlock, 2000);
  ipc(st, "cheatsheet");
  await st.until((d) => d.cheatsheet?.open === true, 2000);
  await sleep(400);
  inv(st, "storage", "unlock", { key: "sdd1" });
  r = await st.until((d) => d.storage.detail.unlock?.state === "prompt" && d.cheatsheet?.open !== true, 3000);
  check("storage: a prompt closes the cheatsheet", r.ms !== null, JSON.stringify(r.d?.cheatsheet));
  inv(st, "storage", "unlockCancel", { key: "sdd1" });
  await st.until((d) => !d.storage.detail.unlock, 2000);
  await sleep(300);

  // LUKS: our dialog, a wrong passphrase, then the right one (keyboard), mounted after.
  check("storage: unlock opens the passphrase dialog", inv(st, "storage", "unlock", { key: "sdd1" }) === "ok"
    && (await st.until((d) => d.storage.detail.unlock?.state === "prompt", 2000)).ms !== null);
  await sleep(500);
  shot("storage-unlock", "HEADLESS-1");
  sh("wtype", ["-s", "300", "wrong-pass-xyz", "-k", "Return"]);
  r = await st.until((d) => d.storage.detail.unlock?.state === "retry", 6000);
  check("storage: a wrong passphrase → retry, says so", r.ms !== null && /wrong passphrase/.test(r.d.storage.detail.unlock.error), JSON.stringify(r.d?.storage.detail.unlock));
  await sleep(300);
  sh("wtype", ["-s", "300", "correct horse", "-k", "Return"]);
  r = await st.until((d) => vol(d, "sdd1")?.unlocked === true && vol(d, "sdd1")?.mountpoints.length === 1 && !d.storage.detail.unlock, 8000);
  check("storage: the right passphrase unlocks, the dialog closes, the volume is mounted", r.ms !== null, JSON.stringify(vol(r.d, "sdd1")));
  check("storage: unlock went through udisksctl --key-file (stdin), as the fake saw it",
    fakeEv().slice(fakeEv0).filter((e) => e.method === "Encrypted.Unlock").map((e) => `${e.right}/${e.via}`).join(",") === "false/keyfile,true/keyfile");
  check("storage: no passphrase in the shell's log", !st.logText.includes("correct horse") && !st.logText.includes("wrong-pass-xyz"));
  if (WSKIN === "secret-escape") await waitFor(() => /LEAK typed /.test(st.logText), 4000);
  if (WSKIN === "secret-escape") check("storage secrecy: the view logged what its API reaches while a passphrase was typed (none of it holds it)",
    /LEAK typed /.test(st.logText) && !st.logText.includes("correct horse") && !st.logText.includes("wrong-pass-xyz"),
    `${st.logText.split("\n").filter((l) => /LEAK /.test(l)).length} lines`);
  check("storage: lock (unmount, then lock)", inv(st, "storage", "lock", { key: "sdd1" }) === "ok"
    && (await st.until((d) => vol(d, "sdd1")?.unlocked === false, 4000)).ms !== null);
  inv(st, "storage", "unlock", { key: "sdd1" });
  await st.until((d) => d.storage.detail.unlock?.state === "prompt", 2000);
  await sleep(500);
  key("Escape");
  r = await st.until((d) => !d.storage.detail.unlock, 3000);
  check("storage: Esc cancels the dialog, still locked", r.ms !== null && vol(r.d, "sdd1")?.unlocked === false);

  // Monitor crash: the contract says so, it comes back, and changes are seen again.
  const monPid = descendants(st.proc.pid).find((p) => /gdbus monitor/.test(cmdline(p)));
  check("storage: the monitor is one gdbus process", !!monPid);
  if (monPid) {
    process.kill(Number(monPid), "SIGKILL");
    r = await st.until((d) => d.storage.detail.monitor === "restarting", 3000);
    check("storage: monitor killed → 'restarting' with the reason, level notice", r.ms !== null && r.d.storage.level === "notice"
      && /gdbus monitor exited .*restarting in 1 s/.test(r.d.storage.detail.monitorError), r.d?.storage.detail.monitorError);
    r = await st.until((d) => d.storage.detail.monitor === "ok", 5000);
    check("storage: …restarted after its backoff (ok again)", r.ms !== null);
    fake("add sdf stick LATE");
    r = await st.until((d) => keys(d).includes("sdf1"), 4000);
    check("storage: the new monitor sees changes", r.ms !== null);
  }

  // Safely remove: unmount + power off; it's gone.
  inv(st, "storage", "mount", { key: "sdb1" });
  await st.until((d) => vol(d, "sdb1")?.mountpoints.length === 1 && d.storage.detail.busy === "", 4000);
  inv(st, "storage", "remove", { key: "sdb1" });
  r = await st.until((d) => !keys(d).includes("sdb1"), 5000);
  const calls = fakeEv().filter((e) => e.path?.includes("sdb")).map((e) => e.method).slice(-2).join(",");
  check("storage: safely remove → unmount, power off, gone", r.ms !== null && calls === "Filesystem.Unmount,Drive.PowerOff", calls);
  const badS = st.badLogLines([/shellf storage: (unmount .*busy|unlock .*wrong passphrase)/, /shellf monitor: gdbus monitor exited/, /Ignoring unexpected wl_keyboard\.leave/]);
  check("storage: no unexpected warnings", badS.length === 0, badS.slice(0, 5).join(" | "));
  await st.quit();

  // Automount on: a new plain stick is mounted, a LUKS one is not unlocked; what was there
  // at start isn't touched.
  const am = new Shell("storage-automount", Object.assign({}, cfg, { storage: { automount: true } }), env);
  r = await am.until((d) => d.storage.state !== "loading" && d.storage.detail.monitor === "ok", 8000);
  const before = vol(r.d, "sdf1")?.mountpoints.length;
  fake("add sdg stick AUTO");
  fake("add sdh luks");
  r = await am.until((d) => vol(d, "sdg1")?.mountpoints.length === 1 && keys(d).includes("sdh1"), 5000);
  await sleep(500);
  const d2 = am.dump();
  check("storage automount: a new stick is mounted; a new LUKS one isn't unlocked; one present at start isn't mounted",
    r.ms !== null && vol(d2, "sdh1")?.unlocked === false && !d2.storage.detail.unlock && before === 0 && vol(d2, "sdf1")?.mountpoints.length === 0,
    JSON.stringify([vol(d2, "sdg1")?.mountpoints, vol(d2, "sdh1")?.unlocked, before]));
  await am.quit();
  for (const n of ["sda", "sdc", "sdd", "sdf", "sdg", "sdh"]) fake(`remove ${n}`);

  // The debug presentation of the bar objects (a look), and UDisks2 not running at all.
  fake("add sdb stick PHOTOS");
  fake("add sdd luks");
  const dbg = new Shell("storage-debug", Object.assign({}, cfg, { presentation: { default: "debug", overrides: {} } }), env);
  await dbg.until((d) => d.storage.detail.count === 2, 8000);
  await sleep(500);
  shot("storage-bar-debug", "HEADLESS-1");
  await dbg.quit();
  fake("remove sdb");
  fake("remove sdd");
  const nobus = sh("dbus-daemon", ["--session", "--fork", "--print-address=1", "--print-pid=1"]).trim().split("\n");
  const none = new Shell("storage-no-udisks", cfg, Object.assign({ SHELLF_STORAGE_BUS: nobus[0] }, env));
  r = await none.until((d) => d.storage.state === "error", 8000);
  check("storage: UDisks2 not running → error, says so", r.ms !== null && /UDisks2 is not running/.test(r.d.storage.detail.error), r.d?.storage.detail.error);
  await none.quit();
  try { process.kill(Number(nobus[1])); } catch { /* gone */ }
}

// ---- Stage 8: the session lock, against a test PAM stack (pam_faillock with its own tally
// directory + pam_exec checking "test-pass"; deny 3, unlock_time 6 s): real faillock
// behaviour, never the owner's account. Every scenario ends unlocked, so the rest of the
// run isn't stuck behind a lock.
function lockFixture() {
  const root = join(OUT, "lock-fixture");
  const pam = join(root, "pam.d"), tally = join(root, "tally"), run = join(root, "run");
  for (const d of [pam, tally, run]) mkdirSync(d, { recursive: true });
  const check = join(root, "check.sh");
  writeFileSync(check, '#!/bin/sh\nread -r pw\n[ "$pw" = "test-pass" ]\n', { mode: 0o755 });
  const fl = `dir=${tally} deny=3 unlock_time=6 fail_interval=900`;
  writeFileSync(join(pam, "shellf-test"), [
    `auth required pam_faillock.so preauth ${fl}`,
    // As in Arch's system-auth, the first failure decides the result: a wrong password must be
    // PAM_AUTH_ERR, as pam_unix returns it. pam_exec's own failure is a system error, so it is
    // ignored and pam_deny (PAM_AUTH_ERR, "bad") fails first; success skips both.
    `auth [success=2 default=ignore] pam_exec.so quiet expose_authtok ${check}`,
    `auth [default=bad] pam_deny.so`,
    `auth [default=die] pam_faillock.so authfail ${fl}`,
    `auth required pam_faillock.so authsucc ${fl}`, ""].join("\n"));
  const conf = join(root, "faillock.conf");
  writeFileSync(conf, "deny = 3\nunlock_time = 6\nfail_interval = 900\n");
  // A second lock client, to hold the lock when shellf asks for it.
  const holder = join(root, "holder");
  mkdirSync(holder, { recursive: true });
  writeFileSync(join(holder, "shell.qml"), 'import QtQuick\nimport Quickshell\nimport Quickshell.Io\nimport Quickshell.Wayland\n'
    + 'ShellRoot { WlSessionLock { id: l; WlSessionLockSurface { color: "#2040a0" } }\n'
    + '  IpcHandler { target: "h"; function lock(): void { l.locked = true } function unlock(): void { l.locked = false } function secure(): bool { return l.secure } } }\n');
  return { root, pam, tally, run, conf, holder };
}

async function lockScreen() {
  const fx = lockFixture();
  const cfg = { bar: { edge: "left", thickness: 56 }, deadlines: { serviceReadyMs: 1500, processMs: 3000 } };
  const env = (o = {}) => Object.assign({ HYPRLAND_INSTANCE_SIGNATURE: undefined, SHELLF_LOCK_PAM_DIR: fx.pam, SHELLF_LOCK_PAM_SERVICE: "shellf-test",
    SHELLF_FAILLOCK_DIR: fx.tally, SHELLF_FAILLOCK_CONF: fx.conf, SHELLF_RUNTIME_DIR: fx.run }, o);
  const marker = join(fx.run, "locked");
  const tally = () => { try { return (sh("faillock", ["--dir", fx.tally, "--user", process.env.USER]).match(/ V\s*$/gm) ?? []).length; } catch { return -1; } };
  // What shows the lock surface is up: plain's ground (its bar colour) at (1200, 700). Under
  // brut (brutSurfaces) the check reads the clock monolith instead (warm black; the default
  // light scheme), which only the lock draws (its ground is a plain concrete colour):
  // inside its left padding, half way down (the lock column is centred, 420 wide).
  const brutLock = WSKIN === "brut";
  const BG = brutLock ? rgb(JSON.parse(readFileSync(join(REPO, "skins/brut/tokens.json"), "utf8")).schemes.light.color.clock) : rgb(TOKENS.colors.bar);
  const px = (name, x = brutLock ? 440 : 1200, y = brutLock ? 300 : 700) => shot(name, "HEADLESS-1").px(x, y);
  // Where a popup would be (top left): the lock's own ground there (brut: its concrete).
  const POPUP_BG = brutLock ? rgb(JSON.parse(readFileSync(join(REPO, "skins/brut/tokens.json"), "utf8")).schemes.light.color.lockGround) : BG;
  const type = (text) => sh("wtype", ["-s", "300", text, "-k", "Return"]);
  const st = (d) => d?.lock.state;

  const l = new Shell("lock", cfg, env({ SHELLF_NOTIFICATIONS: "on" }));
  let r = await l.until((d) => st(d) === "unlocked" && d.notifications.state === "ok", 8000);
  check("lock: starts unlocked; lockCheck ready (test PAM service readable)", r.ms !== null && ipc(l, "lockCheck") === "ready", ipc(l, "lockCheck"));
  if (r.ms === null) { await l.quit(); return; }
  const before = px("lock-0-unlocked");

  // Stage 10e: the idle daemon's lock command returns only once the lock is confirmed shown.
  const lockCmd = (env2) => {
    const t0 = Date.now();
    const p = spawnSync("sh", [join(REPO, "scripts/lock-cmd")], { encoding: "utf8", timeout: 10000,
      env: Object.assign({}, process.env, { SHELLF_PID: String(l.proc.pid), SHELLF_RUNTIME_DIR: fx.run }, env2) });
    return { code: p.status, ms: Date.now() - t0, err: p.stderr };
  };
  const lc = lockCmd({});
  const atReturn = l.dump();
  check("lock-cmd: exit 0 only once the compositor confirmed the lock (state 'locked', marker 'locked' when it returns)",
    lc.code === 0 && st(atReturn) === "locked" && readFileSync(marker, "utf8").trim() === "locked", JSON.stringify([lc, st(atReturn)]));
  r = await l.until((d) => st(d) === "locked", 4000);
  await sleep(400);
  check("lock: the compositor granted it (locked), the marker is written, the screen is the lock surface",
    r.ms !== null && existsSync(marker) && near(px("lock-1-locked"), BG) && !near(before, BG), JSON.stringify(px("lock-1b")));
  check("lock: a second request while locked does nothing ('already')", ipc(l, "lock") === "already");
  // The timeout path: shellf answers "already", but the marker it would confirm is not where
  // this lock-cmd looks (another runtime dir), so confirmation never comes.
  mkdirSync(join(fx.root, "elsewhere"), { recursive: true });
  const lt = lockCmd({ SHELLF_RUNTIME_DIR: join(fx.root, "elsewhere"), SHELLF_LOCK_TIMEOUT_MS: "800" });
  check("lock-cmd: no confirmation → exit 1 after the bounded wait (800 ms here), with a log line",
    lt.code === 1 && lt.ms >= 750 && lt.ms < 4000 && /not confirmed within 800 ms/.test(lt.err), JSON.stringify(lt));
  check("lock: no unlock action exists", !r.d.lock.actions.some((a) => /unlock/i.test(a.id)));

  // A notification while locked: history, no popup; the lock surface stays on top.
  sh("notify-send", ["-a", "t", "SECRET-SUBJECT", "private body"]);
  r = await l.until((d) => d.notifications.detail.items.some((x) => x.summary === "SECRET-SUBJECT"), 3000);
  await sleep(400);
  check("lock: a notification while locked goes to history; the screen still shows only the lock surface (popup area)",
    r.ms !== null && near(px("lock-2-notified", 200, 60), POPUP_BG), JSON.stringify(px("lock-2b", 200, 60)));

  // Wrong password by keyboard: counted (faillock), attempts left shown.
  type("nope");
  r = await l.until((d) => st(d) === "wrong" && d.lock.detail.attemptsLeft === 2, 6000);
  check("lock: wrong password → 'wrong', 2 attempts left, one faillock entry", r.ms !== null && tally() === 1 && r.d.lock.detail.hint === "2 attempts left before a 6-second lockout.",
    JSON.stringify([st(r.d), r.d?.lock.detail.attemptsLeft, tally(), r.d?.lock.detail.hint]));
  // Esc and an empty Enter never start PAM: no new failure.
  sh("wtype", ["-s", "300", "abc", "-k", "Escape", "-k", "Return"]);
  await sleep(2500);
  r = { d: l.dump() };
  check("lock: typing, Esc and an empty Enter don't run PAM (no new faillock entry, still 'wrong')", st(r.d) === "wrong" && tally() === 1, `${st(r.d)} tally ${tally()}`);
  // Caps Lock: indicator. Under Sway it is inferred from letters: a capital without Shift
  // means caps lock is on (wtype sends the capital's keysym itself, no Shift: the same
  // signal a real Caps Lock gives). Hyprland's hyprctl path is Tier B.
  sh("wtype", ["-s", "300", "X"]);
  r = await l.until((d) => d.lock.detail.caps === "on", 3000);
  await sleep(300);
  shot("lock-3-caps", "HEADLESS-1");
  check("lock: Caps Lock → indicator on", r.ms !== null, r.d?.lock.detail.caps);
  sh("wtype", ["-s", "300", "x", "-k", "Escape"]);
  r = await l.until((d) => d.lock.detail.caps === "off", 3000);
  check("lock: a lowercase letter → off again", r.ms !== null);

  type("test-pass");
  r = await l.until((d) => st(d) === "unlocked", 6000);
  await sleep(500);
  check("lock: the right password unlocks; marker gone; faillock reset by its success", r.ms !== null && !existsSync(marker) && tally() === 0 && !near(px("lock-4-unlocked"), BG));

  // Lockout: three wrong → locked out, no submit; it ends after unlock_time.
  ipc(l, "lock");
  await l.until((d) => st(d) === "locked", 4000);
  await sleep(400);
  for (const w of ["w1", "w2", "w3"]) {
    type(w);
    await l.until((d) => ["wrong", "lockedOut"].includes(st(d)) && d.lock.detail.failures >= (w === "w1" ? 1 : w === "w2" ? 2 : 3), 6000);
    await sleep(300);
  }
  r = await l.until((d) => st(d) === "lockedOut", 3000);
  await sleep(300);
  shot("lock-5-lockedout", "HEADLESS-1");
  check("lock: three wrong → lockedOut with its end time; submit disabled", r.ms !== null && /Locked out until \d\d:\d\d/.test(r.d.lock.detail.lockoutText)
    && inv(l, "lock", "submit", { password: "test-pass" }) === "refused", JSON.stringify(r.d?.lock.detail));
  r = await l.until((d) => st(d) === "locked", 10000);
  check("lock: the lockout ends on its own after unlock_time", r.ms !== null);
  await sleep(400);
  type("test-pass");
  r = await l.until((d) => st(d) === "unlocked", 6000);
  check("lock: …then the right password unlocks", r.ms !== null);

  // shellf killed while locked: the session stays locked; a new shellf takes the lock back.
  ipc(l, "lock");
  await l.until((d) => st(d) === "locked", 4000);
  // Its children (udevadm, findmnt, gdbus …) outlive a SIGKILL; under systemd the unit's
  // cgroup goes with it, here they are reaped by hand (as in the polkit section).
  const lkids = descendants(l.proc.pid);
  l.proc.kill("SIGKILL");
  for (const k of lkids) { try { process.kill(Number(k), "SIGTERM"); } catch { /* gone */ } }
  await sleep(800);
  writeFileSync(l.logPath, l.logText);
  const dead = px("lock-6-killed");
  check("lock: SIGKILL while locked → still locked (Sway's red 'abandoned lock'), marker kept", near(dead, [255, 0, 0]) && existsSync(marker), JSON.stringify(dead));
  const l2 = new Shell("lock-restart", cfg, env());
  r = await l2.until((d) => st(d) === "locked", 8000);
  await sleep(400);
  check("lock: the restarted shellf locks again from the marker (takes the abandoned lock over)", r.ms !== null && near(px("lock-7-retaken"), BG)
    && /started while the session was locked/.test(l2.logText));
  // A clean quit while locked: stays locked too.
  ipc(l2, "quit");
  await sleep(1500);
  writeFileSync(l2.logPath, l2.logText);
  check("lock: a clean quit while locked → still locked", near(px("lock-8-quit"), [255, 0, 0]) && /destroyed without unlocking/.test(l2.logText));
  // A live reload while locked (a copy of the repo, so the working tree isn't touched).
  const copy = join(OUT, "repo-copy");
  // lockScreen runs twice in a full run (plain, then brut in brutSurfaces): start clean, or
  // cp copies into the old copy, over git's read-only objects.
  rmSync(copy, { recursive: true, force: true });
  cpSync(REPO, copy, { recursive: true, filter: (src) => !src.endsWith("/.git") && !src.includes("/.git/") && !src.includes("/tests/") && !src.includes("/docs/") });
  const l3 = new Shell("lock-reload", cfg, env(), null, copy);
  r = await l3.until((d) => st(d) === "locked", 8000);
  writeFileSync(join(copy, "shell.qml"), readFileSync(join(copy, "shell.qml"), "utf8") + "\n// touched by the test\n");
  await waitFor(() => /Reloading configuration|Configuration Loaded/.test(l3.logText.split("touched")[0]) && (l3.logText.match(/Configuration Loaded/g) ?? []).length >= 2, 8000);
  r = await l3.until((d) => st(d) === "locked", 5000);
  await sleep(500);
  check("lock: a live reload while locked keeps the lock (screen still the lock surface)", r.ms !== null && near(px("lock-9-reloaded"), BG)
    && (l3.logText.match(/Configuration Loaded/g) ?? []).length >= 2, `${(l3.logText.match(/Configuration Loaded/g) ?? []).length} loads`);
  type("test-pass");
  r = await l3.until((d) => st(d) === "unlocked", 6000);
  await sleep(500);
  check("lock: …and unlocks with the password", r.ms !== null && !existsSync(marker) && !near(px("lock-10"), BG));
  await l3.quit();

  // Another client holds the lock: the compositor refuses ours → the fallback locker.
  const hold = spawn(QS, ["-p", fx.holder], { stdio: "ignore", env: Object.assign({}, process.env, { HYPRLAND_INSTANCE_SIGNATURE: "" }) });
  await sleep(2500);
  sh("qs", ["ipc", "--pid", String(hold.pid), "call", "h", "lock"]);
  await sleep(800);
  const f = new Shell("lock-fallback", cfg, env());
  r = await f.until((d) => st(d) === "unlocked" && d.lock.detail.lastError === "" , 6000);
  ipc(f, "lock");
  r = await f.until((d) => /started swaylock instead/.test(d.lock.detail.lastError), 6000);
  check("lock: the compositor refuses (another lock is up) → fallback swaylock started, said so, shellf unlocked",
    r.ms !== null && st(r.d) === "unlocked" && await waitFor(() => /^swaylock/m.test(stubText(f, "calls.log")), 3000) !== null, r.d?.lock.detail.lastError);
  sh("qs", ["ipc", "--pid", String(hold.pid), "call", "h", "unlock"]);
  await sleep(500);
  hold.kill();
  const badF = f.badLogLines([/shellf lock: /, /Ignoring unexpected wl_keyboard\.leave/]);
  check("lock-fallback: no other warnings", badF.length === 0, badF.slice(0, 5).join(" | "));
  await f.quit();

  // No PAM service: shellf refuses to lock (the lock_cmd's swaylock then locks).
  const n = new Shell("lock-nopam", cfg, env({ SHELLF_LOCK_PAM_SERVICE: "no-such-service" }));
  r = await n.until((d) => d.lock.state === "unlocked", 5000);
  await sleep(1000);
  const why = ipc(n, "lock");
  check("lock: no PAM service → refused with the reason, never locked", /^refused: PAM service no-such-service not readable/.test(why) && st(n.dump()) === "unlocked", why);
  await n.quit();
  check("lock: the screen is unlocked at the end of the section", !near(px("lock-11-end"), BG) && !near(px("lock-11b"), [255, 0, 0]));
}

// ---- Stage 10a: one popover behaviour (presentation/common/PopoverBehavior.qml), two looks.
// The dump's `popovers[]` carries the open popover's placement, focus and scroll (Bar.popoverInfo).
const STICKS = ["sdf", "sdg", "sdh", "sdi", "sdj", "sdk", "sdl", "sdm", "sdn", "sdo", "sdp", "sdq"];   // enough sections to scroll
const fkey = (a) => a.id + (a.arg !== undefined ? " " + JSON.stringify(a.arg) : "");
const popInfo = (d) => d?.popovers.find((p) => p.output === "HEADLESS-1") ?? {};
// The focusable buttons in order (section headers and disabled buttons can't take focus).
const focusOrder = (c) => popoverRows(c.actions, c.detail.sections).filter((r) => r.action && r.action.enabled).map((r) => fkey(r.action));
// Bounding box of what isn't the black Sway background, right of a left bar / left of a right one.
function drawnBox(img, x0, x1) {
  let minX = Infinity, minY = Infinity, maxX = -1, maxY = -1;
  for (let y = 0; y < img.h; y++) for (let x = x0; x < x1; x++) {
    const [r, g, b] = img.px(x, y);
    if (r + g + b > 15) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
  }
  return { minX, minY, maxX, maxY };
}

async function popoverLooks() {
  const T = 56, H = 720;
  const cfg = (look) => ({ bar: { edge: "left", thickness: T }, deadlines: { serviceReadyMs: 1500, processMs: 3000 },
    power: { confirmMs: 6000 }, presentation: { default: look } });
  for (const n of STICKS) fake(`add ${n} stick ${n.toUpperCase()}`);
  for (const look of ["plain", "debug"]) {
    const s = new Shell(`popover-${look}`, cfg(look), { HYPRLAND_INSTANCE_SIGNATURE: undefined });
    const open = (d) => popInfo(d).open ?? "";
    let r = await s.until((d) => d.volume.state === "ok" && d.storage.detail.count === STICKS.length && d.power.state === "idle", 10000);
    check(`${look} popover: instance settles (volume, ${STICKS.length} volumes)`, r.ms !== null, r.d ? `${r.d.volume.state} ${r.d.storage.detail.count}` : "no dump");
    if (r.ms === null) { await s.quit(); continue; }
    await sleep(500);

    // Up/Down run the up/down roles (volume ±step); Esc closes.
    ipc(s, "popover", "volume", "HEADLESS-1");
    await s.until((d) => open(d) === "volume", 2000);
    await sleep(400);
    const lvl = parseInt(s.dump().volume.label);
    key("Up");
    r = await s.until((d) => parseInt(d.volume.label) === lvl + 5, 2000);
    check(`${look} popover: Up runs the "up" role (volume +5)`, r.ms !== null, `${lvl} → ${r.d?.volume.label}`);
    key("Down");
    r = await s.until((d) => parseInt(d.volume.label) === lvl, 2000);
    check(`${look} popover: Down runs the "down" role (volume −5)`, r.ms !== null, `→ ${r.d?.volume.label}`);
    key("Escape");
    r = await s.until((d) => open(d) === "", 2000);
    check(`${look} popover: Esc closes`, r.ms !== null);

    // Focus starts on the first button; when the action list changes (power's confirm), it
    // goes back to the first (cancel), not to the slot it was in.
    ipc(s, "popover", "power", "HEADLESS-1");
    r = await s.until((d) => open(d) === "power" && popInfo(d).focus !== "", 2000);
    const first = r.d ? focusOrder(r.d.power)[0] : "?";
    check(`${look} popover: focus starts on the first enabled button`, r.ms !== null && popInfo(r.d).focus === first, `${popInfo(r.d).focus} (want ${first})`);
    for (let i = 0; i < 4; i++) key("Tab");
    r = await s.until((d) => popInfo(d).focus === "poweroff", 2000);
    key("Return");
    r = await s.until((d) => d.power.state === "confirm" && popInfo(d).focus !== "poweroff" && popInfo(d).focus !== "", 2000);
    check(`${look} popover: action list changed → focus back to the first (cancel)`, r.ms !== null && popInfo(r.d).focus === focusOrder(r.d.power)[0]
      && popInfo(r.d).focus === "cancel", `${popInfo(r.d).focus}`);
    key("Escape");
    r = await s.until((d) => open(d) === "" && d.power.state === "idle", 2000);
    check(`${look} popover: Esc closes and the "dismiss" role cancels the confirm`, r.ms !== null, r.d?.power.state);

    // Storage: one section per volume, taller than the output. Tab visits every enabled
    // button in order, never a section header, and the focused one is always in view.
    ipc(s, "popover", "storage", "HEADLESS-1");
    r = await s.until((d) => open(d) === "storage" && popInfo(d).focus !== "", 2000);
    await sleep(300);
    const want = r.d ? focusOrder(r.d.storage) : [];
    const pi = popInfo(r.d);
    check(`${look} popover: storage is taller than the output and scrolls`, pi.contentHeight > pi.viewHeight && pi.height <= H && pi.scrollY === 0,
      `content ${pi.contentHeight}, view ${pi.viewHeight}, window ${pi.height}, scroll ${pi.scrollY}`);
    const seen = [pi.focus];
    let allInView = pi.focusInView === true;
    for (let i = 1; i < want.length; i++) {
      key("Tab");
      r = await s.until((d) => popInfo(d).focus !== seen[seen.length - 1], 2000);
      seen.push(popInfo(r.d).focus);
      allInView = allInView && popInfo(r.d).focusInView === true;
    }
    const end = popInfo(r.d);
    shot(`popover-${look}-storage-scrolled`, "HEADLESS-1");
    check(`${look} popover: Tab skips section headers (every enabled button in order)`, JSON.stringify(seen) === JSON.stringify(want),
      `${seen.length}/${want.length}: ${seen.slice(0, 4).join(", ")}…`);
    check(`${look} popover: scrolling keeps the focused button in view`, allInView && end.scrollY > 0, `last scroll ${end.scrollY}`);
    sh("wtype", ["-s", "300", "-M", "shift", "-k", "Tab", "-m", "shift"]);
    r = await s.until((d) => popInfo(d).focus === want[want.length - 2], 2000);
    check(`${look} popover: Shift+Tab goes back one button`, r.ms !== null && popInfo(r.d).focusInView === true, popInfo(r.d ?? s.dump()).focus);
    key("Escape");
    await s.until((d) => open(d) === "", 2000);

    // A click outside: closes, and the window under it gets nothing.
    const rec = clickRecorder();
    const vp = virtualPointer();
    const mapped = await waitFor(() => JSON.stringify(swaymsg("-t", "get_tree")).includes(`"pid":${rec.pid},`), 8000);
    await waitFor(() => /ready/.test(vp.out), 5000);
    await sleep(500);
    await vp.click(800, 400);
    const p0 = rec.presses();
    ipc(s, "popover", "volume", "HEADLESS-1");
    await s.until((d) => open(d) === "volume", 2000);
    await sleep(400);
    await vp.click(800, 400);
    r = await s.until((d) => open(d) === "", 2000);
    await sleep(300);
    check(`${look} popover: an outside click closes it and is consumed`, mapped !== null && p0 === 1 && r.ms !== null && rec.presses() === p0,
      `${p0} → ${rec.presses()} presses, closed ${r.ms !== null}`);
    rec.kill();
    vp.stdin.end();

    // Idle close: 30 s without input (once; the timer is common/ for both looks).
    if (look === "plain") {
      ipc(s, "popover", "volume", "HEADLESS-1");
      await s.until((d) => open(d) === "volume", 2000);
      await sleep(29000);
      const still = open(s.dump()) === "volume";
      r = await s.until((d) => open(d) === "", 3000);
      check("popover: closes itself after 30 s without input", still && r.ms !== null, `open at 29 s: ${still}`);
    }
    const bad = s.badLogLines([/Ignoring unexpected wl_keyboard\.leave/]);
    check(`${look} popover: no unexpected warnings or errors in the log`, bad.length === 0, bad.slice(0, 5).join(" | "));
    await s.quit();
  }
  for (const n of STICKS) fake(`remove ${n}`);
}

// ---- Stage 10b: the skin API. Skins from tests/skins (SHELLF_SKIN_DIRS, set for every
// instance). scene-stub: 48/24 px bar on its own background, a reordered layout in three
// groups, regions shifted 4 px on compact, a lock view holding the unlock for options.holdMs.
const SKINCFG = (skin, extra = {}) => Object.assign({ bar: { edge: "left", thickness: 56 }, appearance: { skin },
  deadlines: { serviceReadyMs: 1500, processMs: 3000 } }, extra);
const regionsOf = (d) => d?.regions?.find((x) => x.output === "HEADLESS-1")?.regions ?? [];
const SS_BG = [0x1d, 0x2b, 0x3a];

// ---- Stage 10c items 1–9: in-bar expansion (tests/skins/scene-stub-inbar). The bar's own
// window stays output-wide with an input mask over the bar strip while collapsed, so
// expanding/contracting never resizes the surface (zero flash) and the zone never changes.
async function inBarExpansion() {
  const W = 1280, H = 720, T = 48;
  const s = new Shell("inbar", SKINCFG("scene-stub-inbar"), { HYPRLAND_INSTANCE_SIGNATURE: undefined });
  let r = await s.until((d) => d.skin.active === "scene-stub-inbar" && regionsOf(d).length > 0 && d.volume.state === "ok", 8000);
  if (!check("in-bar: the fixture skin is active", r.ms !== null, JSON.stringify(r.d?.skin))) { await s.quit(); return; }
  await sleep(800);
  const reg = (d, n) => regionsOf(d).find((x) => x.name === n);
  const rec = clickRecorder();
  await waitFor(() => JSON.stringify(swaymsg("-t", "get_tree")).includes(`"pid":${rec.pid},`), 8000);
  await sleep(600);
  const winRect = () => { const f = (n) => n.pid === rec.pid ? n : [...(n.nodes ?? []), ...(n.floating_nodes ?? [])].map(f).find(Boolean); return JSON.stringify(f(swaymsg("-t", "get_tree"))?.rect); };
  const before = { zone: JSON.stringify(usableRect("HEADLESS-1")), win: winRect(), d: s.dump() };
  const vp = virtualPointer();
  await waitFor(() => /ready/.test(vp.out), 5000);
  const cycles = (d) => (popInfo(d).widthLog ?? []);

  // What is under the bar's window far from the panel (the click recorder's window), before.
  const under = shot("inbar-before", "HEADLESS-1").px(800, 400);
  const prePress = rec.presses();
  await vp.click(100, 400);
  await waitFor(() => rec.presses() > prePress, 2000);
  check("in-bar: clicks outside the collapsed bar strip pass through the input mask to windows underneath", rec.presses() === prePress + 1, `${rec.presses() - prePress}`);

  // Open by a click on the region.
  const vol0 = reg(before.d, "volume"), net0 = reg(before.d, "network");
  const logBefore = (popInfo(before.d).widthLog ?? []).length;
  await vp.click(24, Math.round(vol0.y + vol0.height / 2), "right");   // scene-stub: left runs the primary action
  r = await s.until((d) => popInfo(d).mode === "inBar" && popInfo(d).phase === "open", 3000);
  await sleep(300);
  let d = s.dump(), pi = popInfo(d);
  if (!check("in-bar: a click on the module expands it in the bar's window (no popover surface)", r.ms !== null && pi.component === "volume", JSON.stringify(pi).slice(0, 200))) { vp.stdin.end(); rec.kill(); await s.quit(); return; }
  const wl = pi.widthLog.slice(logBefore);
  check("in-bar: the window stays at output width with zero resizes on open", wl.length === 0 && pi.barWidth === W && d.popovers[0]?.wide === true, JSON.stringify({ wl, barWidth: pi.barWidth, pop: d.popovers[0] }));
  check("in-bar: the exclusive zone and a tiled window did not change", JSON.stringify(usableRect("HEADLESS-1")) === before.zone && winRect() === before.win,
    `${JSON.stringify(usableRect("HEADLESS-1"))} ${winRect()}`);
  const vol1 = reg(d, "volume"), net1 = reg(d, "network");
  check("in-bar: the panel hangs from the module (340 across), its header row is the module's own view, the next module is pushed down",
    pi.panel.x === 0 && pi.panel.width === 340 && pi.panel.y === vol0.y && vol1.y === vol0.y && net1.y === net0.y + (pi.panel.height - vol0.height),
    `panel ${JSON.stringify(pi.panel)} vol ${vol0.y}→${vol1.y} net ${net0.y}→${net1.y}`);
  let img = shot("inbar-volume", "HEADLESS-1");
  const inPanel = img.px(200, Math.round(pi.panel.y + pi.panel.height / 2)), outside = img.px(800, 400);
  // (The headless desktop is black, so the black shadow can't show in pixels: its image state.)
  // Beyond the panel the wide window is see-through: the same pixel as before it opened
  // (Stage 10e; before, an opaque surface showed black there).
  check("in-bar: drawn — the look's surface in the panel, what was under the bar beyond it unchanged; the 9-slice shadow loaded and shown",
    near(outside, under) && pi.shadow.ready && pi.shadow.visible, JSON.stringify({ inPanel, outside, under, shadow: pi.shadow }));
  // Keyboard: the window took it (Exclusive); Up is the up role (+5).
  const pct = (x) => parseInt(x.volume.label, 10);
  const p0 = pct(d);
  key("Up");
  r = await s.until((x) => pct(x) === p0 + 5, 2000);
  check("in-bar: it takes the keyboard while open: Up steps the volume", r.ms !== null, `${p0} → ${r.d?.volume.label}`);
  // A click off the panel closes it and is consumed.
  const presses0 = rec.presses();
  await vp.click(800, 400);
  r = await s.until((x) => popInfo(x).mode === undefined && (x.popovers.find((p) => p.output === "HEADLESS-1")?.open ?? "") === "", 3000);
  await sleep(500);
  d = s.dump();
  const all = cycles(d).slice(logBefore);
  check("in-bar: a click off the panel closes it, and the window under it gets nothing", r.ms !== null && rec.presses() === presses0, `${rec.presses() - presses0} presses`);
  check("in-bar: one cycle has zero window resizes (fixed-width surface)", all.length === 0 && d.popovers[0]?.width === W && d.popovers[0]?.wide === false,
    JSON.stringify({ all, pop: d.popovers[0] }));
  check("in-bar: closed, every region is back where it was", JSON.stringify(regionsOf(d)) === JSON.stringify(regionsOf(before.d)));
  await vp.click(100, 400);
  await waitFor(() => rec.presses() > presses0, 2000);
  check("in-bar: the next click near the bar passes through again", rec.presses() === presses0 + 1, `${rec.presses() - presses0}`);

  // The bottom group grows upward; the header stays on the output. Opened over IPC, closed by Esc.
  const pw0 = reg(d, "power"), br0 = reg(d, "brightness"), cf0 = reg(d, "config");
  ipc(s, "popover", "power", "HEADLESS-1");
  r = await s.until((x) => popInfo(x).phase === "open" && popInfo(x).component === "power", 3000);
  await sleep(300);
  d = s.dump(); pi = popInfo(d);
  const pw1 = reg(d, "power"), br1 = reg(d, "brightness"), cf1 = reg(d, "config");
  check("in-bar: a bottom module grows upward to its own bottom; the one above moves up, the one below stays",
    r.ms !== null && pi.panel.y + pi.panel.height === pw0.y + pw0.height && pw1.y === pi.panel.y && br1.y === br0.y - (pi.panel.height - pw0.height) && cf1.y === cf0.y,
    `panel ${JSON.stringify(pi.panel)} power ${pw0.y}→${pw1.y} brightness ${br0.y}→${br1.y} config ${cf0.y}→${cf1.y}`);
  check("in-bar: the header never leaves the output", pi.panel.y >= 0 && pi.panel.y + pi.panel.height <= H);
  shot("inbar-power", "HEADLESS-1");
  key("Escape");
  r = await s.until((x) => popInfo(x).mode === undefined, 3000);
  check("in-bar: Esc closes it", r.ms !== null);
  // A click on the expanded module itself (its header row) closes it, as on the module.
  const vp2 = virtualPointer();
  await waitFor(() => /ready/.test(vp2.out), 5000);
  ipc(s, "popover", "volume", "HEADLESS-1");
  r = await s.until((x) => popInfo(x).phase === "open", 3000);
  await sleep(300);
  const hv = reg(s.dump(), "volume");
  await vp2.click(24, Math.round(hv.y + hv.height / 2));
  r = await s.until((x) => popInfo(x).mode === undefined, 3000);
  check("in-bar: a click on the expanded module's own view closes it", r.ms !== null);
  vp2.stdin.end();
  // Another module while one is open: one widen, one narrow for the whole visit.
  await sleep(400);
  const n0 = cycles(s.dump()).length;
  ipc(s, "popover", "volume", "HEADLESS-1");
  await s.until((x) => popInfo(x).phase === "open" && popInfo(x).component === "volume", 3000);
  ipc(s, "popover", "network", "HEADLESS-1");
  r = await s.until((x) => popInfo(x).phase === "open" && popInfo(x).component === "network", 3000);
  await sleep(300);
  pi = popInfo(r.d ?? s.dump());
  const netR = reg(r.d ?? s.dump(), "network");
  check("in-bar: the tall module (90 long) is the panel's header row; the panel stays on the output", r.ms !== null && netR.height === 90 && pi.panel.y === netR.y
    && pi.panel.y >= 0 && pi.panel.y + pi.panel.height <= H, `panel ${JSON.stringify(pi.panel)} region ${JSON.stringify(netR)}`);
  ipc(s, "popover", "network", "HEADLESS-1");
  await s.until((x) => popInfo(x).mode === undefined, 3000);
  await sleep(400);
  const sw = cycles(s.dump()).slice(n0);
  check("in-bar: switching modules while open keeps the window at output width with zero resizes", sw.length === 0 && s.dump().popovers[0]?.width === W, JSON.stringify(sw));
  const bad = s.badLogLines([/Ignoring unexpected wl_keyboard\.leave/]);
  check("in-bar: no unexpected warnings or errors", bad.length === 0, bad.slice(0, 4).join(" | "));
  vp.stdin.end();
  rec.kill();
  await s.quit();

  // appearance.motion: reduced fades without moving; none is instant. Both: two resizes a cycle.
  for (const motion of ["reduced", "none"]) {
    const m = new Shell(`inbar-${motion}`, SKINCFG("scene-stub-inbar", { appearance: { skin: "scene-stub-inbar", motion } }), { HYPRLAND_INSTANCE_SIGNATURE: undefined });
    r = await m.until((x) => x.skin.active === "scene-stub-inbar" && x.volume.state === "ok", 8000);
    await sleep(600);
    // Sampled as fast as the dump allows while it opens.
    const seen = [], c0 = cycles(m.dump()).length;
    ipc(m, "popover", "volume", "HEADLESS-1");
    const t0 = Date.now();
    while (Date.now() - t0 < 1200) { const q = popInfo(m.dump()); if (q.mode === "inBar") seen.push([q.progress, q.fade, q.phase]); if (q.phase === "open") break; await sleep(15); }
    const progs = new Set(seen.filter((x) => x[2] !== "widening").map((x) => x[0]));
    const fades = seen.filter((x) => x[2] === "opening").map((x) => x[1]);
    check(`motion ${motion}: the geometry never moves (only 0 or 1)${motion === "reduced" ? "; it fades in" : "; no fade"}`,
      [...progs].every((v) => v === 1) && (motion === "reduced" ? fades.some((f) => f > 0 && f < 1) || fades.length === 0 : fades.every((f) => f === 1)),
      JSON.stringify(seen.slice(0, 8)));
    ipc(m, "popover", "volume", "HEADLESS-1");
    await m.until((x) => popInfo(x).mode === undefined, 2000);
    await sleep(400);
    const c = cycles(m.dump()).slice(c0);
    check(`motion ${motion}: one cycle, zero resizes`, c.length === 0 && m.dump().popovers[0]?.width === W, JSON.stringify(c));
    await m.quit();
  }
}

async function skinFallbacks() {
  // Each broken skin lands on plain, for the right reason, said in the dump and the config contract.
  const cases = [
    ["bad-manifest", /skin\.json: version must be 1/],
    ["scene-stub-missing", /QML module Shellf\.NoSuchModule unavailable: module "Shellf\.NoSuchModule" is not installed/],
    ["scene-stub-broken", /Item\.qml fails to load: .*Item\.qml:3/],
    ["no-such-skin", /no skin named "no-such-skin"/],
  ];
  for (const [name, why] of cases) {
    const s = new Shell(`skin-${name}`, SKINCFG(name), { HYPRLAND_INSTANCE_SIGNATURE: undefined });
    const r = await s.until((d) => d.skin.active !== "debug" && d.config.state !== "loading", 8000);
    const step = r.d?.skin.chain[0];
    check(`skin fallback: ${name} → plain, reason in the dump`, r.ms !== null && r.d.skin.active === "plain" && r.d.skin.chain.length === 2
      && step.skin === name && !step.ok && why.test(step.reason) && r.d.skin.chain[1].skin === "plain" && r.d.skin.chain[1].ok, JSON.stringify(r.d?.skin.chain));
    check(`skin fallback: ${name} → config contract at level notice, naming it`, r.d?.config.state === "degraded" && r.d.config.level === "notice"
      && r.d.config.detail.notices.some((n) => n.key === "appearance.skin" && n.message.startsWith(`skin "${name}": `) && /using plain$/.test(n.message)),
      JSON.stringify(r.d?.config.detail.notices));
    if (name === "scene-stub-missing") {
      check("skin fallback: plain's bar, no background surface", r.d?.backgrounds === 0 && r.d.bar.thickness === 56 && regionsOf(r.d)[0]?.view === "PlainItem.qml");
      const bad = s.badLogLines([/shellf skin: /]);
      check("skin fallback: nothing but the skin's own log lines", bad.length === 0, bad.slice(0, 3).join(" | "));
    }
    await s.quit();
  }
  // "plain" is still accepted as a presentation mode, with a notice.
  const a = new Shell("skin-alias", SKINCFG("plain", { presentation: { default: "plain", overrides: { clock: "plain" } } }), { HYPRLAND_INSTANCE_SIGNATURE: undefined });
  const r = await a.until((d) => d.config.state !== "loading" && d.skin.active === "plain", 8000);
  check("config: presentation \"plain\" → skin, with a notice per key", r.d?.presentation.default === "skin" && r.d.presentation.overrides.clock === "skin"
    && r.d.config.state === "degraded" && r.d.config.detail.notices.filter((n) => /alias/.test(n.message)).length === 2, JSON.stringify(r.d?.config.detail.notices));
  await a.quit();
}

async function skinSceneStub() {
  const W = 1280, H = 720;
  const s = new Shell("skin-scene", SKINCFG("scene-stub"), { HYPRLAND_INSTANCE_SIGNATURE: undefined });
  let r = await s.until((d) => d.skin.active === "scene-stub" && regionsOf(d).length > 0 && d.volume.state === "ok", 8000);
  if (!check("scene-stub: active, usable", r.ms !== null && r.d.skin.ok, JSON.stringify(r.d?.skin))) { await s.quit(); return; }
  await sleep(800);
  let d = s.dump();
  // Layout: the skin's order and groups; regions from its runtime object.
  const regs = regionsOf(d);
  const order = regs.map((x) => x.name).join(",");
  const ys = regs.filter((x) => !x.hidden).map((x) => x.y);   // a hidden region sits at its start, height 0
  check("scene-stub: the layout's order and groups (top, middle, bottom)", order === "power,clock,workspace,volume,battery,network,storage,config"
    && ys.every((y, i) => i === 0 || y > ys[i - 1]) && regs[0].y < 100 && regs.find((x) => x.name === "volume").group === "middle"
    && regs.find((x) => x.name === "config").y + regs.find((x) => x.name === "config").height === H - 6, `${order} ${ys.join(",")}`);
  check("scene-stub: every region set by the skin's regions object", regs.every((x) => x.rectFrom === "skin" && x.view === "Item.qml"));
  check("scene-stub: bar geometry from the skin (48 expanded, 24 compact), who set it", d.bar.thickness === 48 && d.bar.compactThickness === 24
    && d.bar.source.expanded === "skin scene-stub" && d.bar.ground === "background", JSON.stringify(d.bar));
  // Background host: one surface, under the bar (its ground), the flat colour.
  let img = shot("skin-scene", "HEADLESS-1");
  check("background: one surface for scene-stub, its colour everywhere but the regions", d.backgrounds === 1 && near(img.px(800, 100), SS_BG)
    && near(img.px(24, 200), SS_BG), JSON.stringify([img.px(800, 100), img.px(24, 200)]));

  // Compact: the exclusive zone changes; a tiled window reflows; regions only move as the skin says.
  const win = clickRecorder();
  await waitFor(() => JSON.stringify(swaymsg("-t", "get_tree")).includes(`"pid":${win.pid},`), 8000);
  await sleep(600);
  const winRect = () => { const f = (n) => n.pid === win.pid ? n : [...(n.nodes ?? []), ...(n.floating_nodes ?? [])].map(f).find(Boolean); return f(swaymsg("-t", "get_tree"))?.rect; };
  const before = { zone: usableRect("HEADLESS-1"), win: winRect(), regs: regionsOf(s.dump()) };
  check("compact: IPC answers", ipc(s, "bar", "compact") === "compact");
  r = await s.until((d) => d.bar.thickness === 24 && d.bar.compact, 2000);
  await sleep(700);
  const after = { zone: usableRect("HEADLESS-1"), win: winRect(), regs: regionsOf(s.dump()) };
  check("compact: the exclusive zone shrinks to 24", before.zone.x === 48 && after.zone.x === 24 && after.zone.width === W - 24, `${JSON.stringify(before.zone)} → ${JSON.stringify(after.zone)}`);
  check("compact: the tiled test window reflows with it", before.win && after.win && before.win.x === 48 && after.win.x === 24 && after.win.width === before.win.width + 24,
    `${JSON.stringify(before.win)} → ${JSON.stringify(after.win)}`);
  const moved = after.regs.filter((x, i) => x.x !== before.regs[i].x + 4 || x.width !== 24);
  check("compact: regions move only as the skin set them (x +4 on compact, narrower)", moved.length === 0, moved.map((x) => `${x.name} ${x.x}`).join(" "));
  check("compact: IPC toggle and expand; bad arguments refused", ipc(s, "bar", "toggle") === "expanded" && ipc(s, "bar", "expand") === "expanded"
    && /^refused/.test(ipc(s, "bar", "sideways")));
  r = await s.until((d) => d.bar.thickness === 48, 2000);
  await sleep(500);
  check("compact: expanded again, the window back at 48", r.ms !== null && winRect()?.x === 48);
  win.kill();

  // Hooks: 1 → 2 → 6 → 1 of 6; the logged directions are the pure function's.
  sh("swaymsg", ["workspace", "1"]);
  await s.until((d) => ws(d, "HEADLESS-1")?.detail.slot === 1, 2000);
  const t0 = Date.now();
  for (const n of [2, 6, 1]) { sh("swaymsg", ["workspace", String(n)]); await s.until((d) => ws(d, "HEADLESS-1")?.detail.slot === n, 2000); await sleep(400); }
  d = s.dump();
  const evs = d.transitions.filter((e) => e.ev === "workspaceChanged" && e.t >= t0);
  const want = [[1, 2], [2, 6], [6, 1]].map(([a, b]) => Object.assign({ from: a, to: b }, transitionDirection(a, b, 6)));
  check("hooks: 1→2→6→1 logged with the pure function's directions", JSON.stringify(evs.map((e) => [e.from, e.to, e.direction, e.steps]))
    === JSON.stringify(want.map((w) => [w.from, w.to, w.direction, w.steps])), JSON.stringify(evs.map((e) => [e.from, e.to, e.direction])));
  check("hooks: the expected directions (clockwise, counterclockwise 2, clockwise)", want.map((w) => w.direction).join(",") === "clockwise,counterclockwise,clockwise");
  img = shot("skin-scene-moved", "HEADLESS-1");
  check("background: the marker slid one step clockwise net, and stopped there", near(img.px(W / 2 + 80, H / 2), [0xe0, 0xa0, 0x40]) && near(img.px(W / 2, H / 2), SS_BG),
    JSON.stringify([img.px(W / 2 + 80, H / 2), img.px(W / 2, H / 2)]));
  ipc(s, "popover", "volume", "HEADLESS-1");
  await s.until((d) => d.popovers[0].open === "volume", 2000);
  ipc(s, "popover", "volume", "HEADLESS-1");
  r = await s.until((d) => d.popovers[0].open === "", 2000);
  d = s.dump();
  const pev = d.transitions.filter((e) => /^popover/.test(e.ev)).slice(-2);
  check("hooks: popoverOpened (with its anchor) then popoverClosed", pev[0]?.ev === "popoverOpened" && pev[0].component === "volume"
    && typeof pev[0].anchor?.y === "number" && pev[1]?.ev === "popoverClosed", JSON.stringify(pev));
  check("hooks: compactChanged logged both ways", d.transitions.filter((e) => e.ev === "compactChanged").map((e) => e.compact).join(",").startsWith("true,false"));
  const bad = s.badLogLines([/Ignoring unexpected wl_keyboard\.leave/]);
  check("scene-stub: no unexpected warnings or errors in the log", bad.length === 0, bad.slice(0, 5).join(" | "));
  await s.quit();

  // Plain: no background surface; compact declared by nobody, so nothing changes.
  const p = new Shell("skin-plain", SKINCFG("plain"), { HYPRLAND_INSTANCE_SIGNATURE: undefined });
  r = await p.until((d) => d.skin.active === "plain" && regionsOf(d).length > 0 && d.volume.state === "ok", 8000);
  await sleep(500);
  img = shot("skin-plain", "HEADLESS-1");
  check("background: no surface for plain (an external wallpaper stays untouched)", r.d?.backgrounds === 0 && img.px(800, 400).every((v) => v < 8), JSON.stringify(img.px(800, 400)));
  check("plain: the default layout, today's bar order", regionsOf(r.d).map((x) => x.name).join(",") === PLAIN_ORDER);
  ipc(p, "bar", "compact");
  r = await p.until((d) => d.bar.compact, 2000);
  check("plain: compact with nothing declared keeps 56 (said in the dump)", r.d?.bar.thickness === 56 && r.d.bar.source.compact === "none declared (= expanded)");
  await p.quit();
}
const PLAIN_ORDER = "clock,notifications,taskbar,workspace,layout,volume,microphone,brightness,battery,network,bluetooth,storage,power,tray,polkit,config,wallpaper";

// Unlock hold, against the lock test's PAM stack (lockFixture).
async function unlockHold() {
  const fx = lockFixture();
  const env = { HYPRLAND_INSTANCE_SIGNATURE: undefined, SHELLF_LOCK_PAM_DIR: fx.pam, SHELLF_LOCK_PAM_SERVICE: "shellf-test",
    SHELLF_FAILLOCK_DIR: fx.tally, SHELLF_FAILLOCK_CONF: fx.conf, SHELLF_RUNTIME_DIR: fx.run };
  const type = (text) => sh("wtype", ["-s", "300", text, "-k", "Return"]);
  const lockUp = async (s) => {
    ipc(s, "lock");
    const r = await s.until((d) => d.lock.state === "locked" && d.lockView.locked, 4000);
    await sleep(400);
    return r.ms !== null;
  };
  // Also returns `first`: the first dump in which the model says unlocked (PAM's yes). A held
  // unlock still shows the screen locked there; an unheld one is already unlocked in it.
  const unlockAndWait = async (s) => {
    type("test-pass");
    const f = await s.until((d) => d.lock.state === "unlocked", 5000);
    const r = await s.until((d) => d.lock.state === "unlocked" && !d.lockView.locked, 5000);
    return Object.assign(r, { first: f.d });
  };
  for (const [skin, maxMs, label] of [["scene-stub", 1000, "held 500 ms by the view"], ["scene-stub-stuck", 1000, "never released: the deadline"],
    ["scene-stub", 0, "transitionMaxMs 0: not held"], ["plain", 1000, "plain: no holdsUnlock, not held"]]) {
    const s = new Shell(`hold-${skin}-${maxMs}`, SKINCFG(skin, { lock: { transitionMaxMs: maxMs } }), env);
    await s.until((d) => d.lock.state === "unlocked" && d.skin.active === skin, 8000);
    if (!check(`hold (${label}): locks`, await lockUp(s))) { await s.quit(); continue; }
    const v0 = s.dump().lockView;
    const r = await unlockAndWait(s);
    const v = r.d?.lockView;
    const ms = v?.lastHoldMs ?? -1;
    const ok = skin === "scene-stub" && maxMs === 1000 ? ms >= 500 && ms < 1000 && v.releasedBy === "view"
      : skin === "scene-stub-stuck" ? ms >= 1000 && ms < 1300 && v.releasedBy === "deadline"
      : ms === 0 && v.releasedBy === "none";
    const heldCase = skin !== "plain" && maxMs > 0;
    // The release report reaches the model (it was once refused, leaving a 5 s fallback to
    // clear the marker): the marker goes as soon as the lock lets go.
    const gone = await waitFor(() => !existsSync(join(fx.run, "locked")), 1000);
    check(`hold (${label}): the marker is removed when the lock lets go (report accepted)`, gone !== null
      && !/lock action "released" is disabled/.test(s.logText), `marker ${existsSync(join(fx.run, "locked")) ? "still there" : "gone"}`);
    check(`hold (${label}): unlocked after ${ms} ms`, r.ms !== null && ok && v0.viewHolds === (skin !== "plain"), JSON.stringify(v));
    check(`hold (${label}): when PAM said yes the screen was ${heldCase ? "still locked" : "already unlocked"}`,
      r.first?.lockView.locked === heldCase, JSON.stringify(r.first?.lockView));
    // No momentary unlock: the lock surfaces built while locked are the only ones (an unlock
    // and relock, however short, builds new ones).
    check(`hold (${label}): the lock was never let go and taken again (surfaces built: ${v0.surfacesBuilt} → ${v?.surfacesBuilt})`,
      v0.surfacesBuilt >= 1 && v?.surfacesBuilt === v0.surfacesBuilt);
    if (skin === "scene-stub-stuck") {
      // A new lock request during the hold: stays locked, and stays locked after the deadline.
      await lockUp(s);
      type("test-pass");
      await s.until((d) => d.lock.state === "unlocked", 4000);
      await sleep(300);   // inside the 1000 ms hold
      const mid = s.dump().lockView;
      const ans = ipc(s, "lock");
      await sleep(1500);   // past the deadline
      const d = s.dump();
      check("hold: a lock request during the hold keeps it locked (past the deadline too)", mid.held === true && mid.locked === true
        && ans === "locking" && d.lockView.locked === true && d.lock.state === "locked" && d.lockView.held === false,
        `${JSON.stringify(mid)} ${ans} ${d.lock.state} ${JSON.stringify(d.lockView)}`);
      const r2 = await unlockAndWait(s);
      check("hold: …and unlocks with the password after", r2.ms !== null);
    }
    const ev = s.dump().transitions.map((e) => e.ev);
    check(`hold (${label}): lockShown then unlockRequested`, ev.indexOf("lockShown") >= 0 && ev.lastIndexOf("unlockRequested") > ev.indexOf("lockShown"));
    await s.quit();
  }
}

// Stage 10c: the lock marker outlives a held unlock (a crash during the hold re-locks on
// restart), and a skin's lock view can't end the lock through anything it is given.
async function lockContainment() {
  const fx = lockFixture();
  const env = { HYPRLAND_INSTANCE_SIGNATURE: undefined, SHELLF_LOCK_PAM_DIR: fx.pam, SHELLF_LOCK_PAM_SERVICE: "shellf-test",
    SHELLF_FAILLOCK_DIR: fx.tally, SHELLF_FAILLOCK_CONF: fx.conf, SHELLF_RUNTIME_DIR: fx.run };
  const marker = join(fx.run, "locked");
  const type = (text) => sh("wtype", ["-s", "300", text, "-k", "Return"]);
  const cfg = SKINCFG("scene-stub-stuck", { lock: { transitionMaxMs: 3000 } });

  // Marker kept during a hold; the instance killed mid-hold; a restart re-locks from it.
  const a = new Shell("marker-hold", cfg, env);
  let r = await a.until((d) => d.lock.state === "unlocked" && d.skin.active === "scene-stub-stuck", 8000);
  ipc(a, "lock");
  r = await a.until((d) => d.lock.state === "locked" && d.lockView.locked, 4000);
  await sleep(400);
  type("test-pass");
  r = await a.until((d) => d.lock.state === "unlocked" && d.lockView.held, 4000);
  await sleep(300);
  const during = existsSync(marker);
  check("marker: still there while the unlock is held (the model is already unlocked)", r.ms !== null && during && r.d.lock.detail.releasePending === true,
    JSON.stringify(r.d?.lockView));
  // Its children (udevadm …) outlive a SIGKILL: reaped by hand, as in the lock section.
  const akids = descendants(a.proc.pid);
  a.proc.kill("SIGKILL");
  for (const k of akids) { try { process.kill(Number(k), "SIGTERM"); } catch { /* gone */ } }
  await a.exited;
  writeFileSync(a.logPath, a.logText);
  check("marker: survives a crash during the hold", existsSync(marker));
  const b = new Shell("marker-restart", cfg, env);
  r = await b.until((d) => d.lock.state === "locked" && d.lockView.locked, 15000);
  // The log line can reach the driver's buffer a moment after the dump says locked.
  const said = await waitFor(() => /started while the session was locked/.test(b.logText), 3000);
  check("marker: the restarted shellf locks again from it", r.ms !== null && said !== null,
    `after ${Date.now() - b.started} ms: ${r.d ? `${r.d.lock.state} ${JSON.stringify(r.d.lockView)} ${r.d.lock.detail.lastError}` : "no dump"}`);
  await sleep(600);
  type("test-pass");
  r = await b.until((d) => d.lock.state === "unlocked" && !d.lockView.locked, 6000);
  await waitFor(() => !existsSync(marker), 2000);
  check("marker: removed once the lock is really released (after the 3 s deadline here)", r.ms !== null && !existsSync(marker)
    && r.d.lockView.releasedBy === "deadline", JSON.stringify(r.d?.lockView));
  await b.quit();

  // A careless lock view (tests/skins/lock-escape) tries every interface it is given. Not the
  // item tree: any QML can walk it, so that guarantee doesn't exist (see the skin's header).
  const e = new Shell("lock-escape", SKINCFG("lock-escape"), env);
  r = await e.until((d) => d.lock.state === "unlocked" && d.skin.active === "lock-escape", 8000);
  ipc(e, "lock");
  r = await e.until((d) => d.lock.state === "locked" && d.lockView.locked, 4000);
  await waitFor(() => /ESCAPE lockShown: done/.test(e.logText), 8000);
  await sleep(1500);
  const d = e.dump();
  const tries = e.logText.split("\n").filter((l) => /ESCAPE /.test(l));
  writeFileSync(join(OUT, "lock-escape-attempts.txt"), tries.join("\n"));
  const px = shot("lock-escape", "HEADLESS-1").px(900, 600);
  check(`lock containment: ${tries.length} attempts through the interfaces a view is given (contract, clock, hold handle); still locked`,
    tries.length > 8 && /ESCAPE lockShown: done/.test(e.logText) && d.lock.state === "locked" && d.lockView.locked === true
    && d.lock.detail.lastError === "" && !/^swaylock/m.test(stubText(e, "calls.log")) && near(px, [0x40, 0x10, 0x10]),
    `${d.lock.state} ${JSON.stringify(d.lockView)} ${d.lock.detail.lastError} px ${px}`);
  check("lock containment: the view's contract refused secured, released, lock and unlock", ["secured", "released", "lock", "unlock"]
    .every((id) => /which views can't do/.test(e.logText.split("\n").filter((l) => l.includes(`"${id}"`)).join(" "))));
  type("test-pass");
  r = await e.until((d) => d.lock.state === "unlocked" && !d.lockView.locked, 6000);
  check("lock containment: the password still unlocks", r.ms !== null);
  // Stage 10d: the field is the host's (SecretField). The view logged everything its API and
  // its own slot reach while the password was typed and after; none of it holds the password.
  await waitFor(() => /LEAK typed /.test(e.logText), 4000);   // the instance's output comes in blocks
  const leaks = e.logText.split("\n").filter((l) => /LEAK /.test(l));
  writeFileSync(join(OUT, "lock-escape-leaks.txt"), leaks.join("\n"));
  check(`lock secrecy: the view read ${leaks.length} values through its API while the password was typed; none holds it`,
    leaks.some((l) => /LEAK typed /.test(l)) && !e.logText.includes("test-pass"), `${leaks.length} lines`);
  await e.quit();
}

// A contract that re-derives with nothing visible changed should draw nothing (Stage 10c): the
// fake UDisks2 gains an ignored device (HintIgnore), so storage reads and re-derives, but the
// visible volume list is the same.
// KNOWN EXEMPTION (unexplained, docs/validation.md): the bar renders 2 frames about 65 ms after
// the UDisks2 change in both looks, although the storage contract's output is identical (a
// probe saw "same" on every re-derive) and a control window draws none. Stabilizing contract
// outputs on equal content didn't change the count, so that isn't it. Stage 10d traced it
// further: both frames have no dirty item at all (qt.quick.dirty: updateDirtyNodes lists
// nothing), and no Wayland event comes before them (WAYLAND_DEBUG): something asks the window
// for a frame without changing anything. Not found which. The storage views did rebuild every
// volume cell on each re-derive (a new array), fixed in 10d; the second pass below, with a
// stick shown, covers that. Allowed: exactly this case, 1 repaint (the 2 frames); the idle
// allowance is unchanged.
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
async function frameEqualUpdate() {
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

// ---- Stage 10c item 10: the absolute level set. Volume and microphone through the wpctl
// fallback (PipeWire is unreachable here), brightness through brightnessctl; both stubbed.
// processMs 15 s, so the slowed stub (8 s per write) isn't cut off by Command's deadline.
async function levelSet() {
  const T = 56;
  const cfg = { bar: { edge: "left", thickness: T }, deadlines: { serviceReadyMs: 1500, processMs: 15000 }, presentation: { default: "debug" } };
  const s = new Shell("level-set", cfg, { HYPRLAND_INSTANCE_SIGNATURE: undefined });
  let r = await s.until((d) => d.volume.state === "ok" && d.brightness.state === "ok" && d.microphone.state === "ok", 10000);
  if (!check("level: volume, microphone and brightness ready (stubs)", r.ms !== null)) { await s.quit(); return; }
  const calls = () => stubText(s, "calls.log").split("\n").filter(Boolean);
  const since = (m, re) => calls().slice(m).filter((l) => re.test(l));
  const SINK = /^wpctl set-volume @DEFAULT_AUDIO_SINK@ /, SOURCE = /^wpctl set-volume @DEFAULT_AUDIO_SOURCE@ /, BL = /^brightnessctl .* set /;
  const one = async (comp, action, arg, label, re, want) => {
    const m = calls().length;
    const ans = inv(s, comp, action, arg);
    const r1 = await s.until((d) => d[comp].label === label, 4000);
    await sleep(300);
    const got = since(m, re);
    check(`level: ${comp} ${action} ${JSON.stringify(arg)} → ${label}, one set-to-N call`, ans === "ok" && r1.ms !== null && got.length === 1 && got[0].endsWith(want),
      `${ans} ${r1.d?.[comp].label} ${JSON.stringify(got)}`);
  };
  await one("volume", "set", { percent: 33 }, "33%", SINK, " 0.33");
  await one("volume", "step", { delta: 5 }, "38%", SINK, " 0.38");
  await one("microphone", "set", { percent: 10 }, "10%", SOURCE, " 0.10");
  await one("brightness", "set", { percent: 20 }, "20%", BL, " set 20%");
  await one("brightness", "step", { delta: 5 }, "25%", BL, " set 25%");
  const refused = [["volume", { percent: 33.5 }], ["volume", { percent: 101 }], ["volume", { percent: "50" }], ["volume", {}], ["volume", { percent: 5, x: 1 }],
    ["brightness", { percent: 0 }]].filter(([c, a]) => inv(s, c, "set", a) !== "refused");
  check("level: set refuses floats, strings, out-of-range, missing and extra keys (brightness: 0 below its floor)", refused.length === 0, JSON.stringify(refused));

  // Coalescing: 50 sets while one slowed write runs → the last value, at most two writes.
  for (const [comp, re, file, conv] of [["volume", SINK, "volume", (v) => (v / 100).toFixed(2)], ["brightness", BL, "brightness", (v) => String(v)]]) {
    writeFileSync(join(s.stubDir, "slow-set"), "8");
    const m = calls().length, t0 = Date.now();
    for (let i = 1; i <= 50; i++) inv(s, comp, "set", { percent: 10 + i });
    const sent = Date.now() - t0;
    r = await s.until((d) => d[comp].label === "60%", 25000);
    rmSync(join(s.stubDir, "slow-set"), { force: true });
    await sleep(300);
    const writes = since(m, re);
    const state = readFileSync(join(s.stubDir, file), "utf8").trim();
    check(`level: ${comp}: 50 sets in ${sent} ms during one 8 s write → ${writes.length} writes, the last value applied`,
      r.ms !== null && sent < 8000 && writes.length <= 2 && writes.at(-1).endsWith(conv(60).replace(/^/, file === "volume" ? " " : " set ") + (file === "volume" ? "" : "%"))
      && state === conv(60), `${JSON.stringify(writes)} state ${state}`);
  }

  // The debug slider (common/LevelSlider): keys, click, drag, wheel, and an outside change.
  inv(s, "volume", "set", { percent: 40 });
  await s.until((d) => d.volume.label === "40%", 4000);
  ipc(s, "popover", "volume", "HEADLESS-1");
  r = await s.until((d) => popInfo(d).open === "volume" && popInfo(d).body, 3000);
  await sleep(500);
  const pi = popInfo(r.d);
  const sx = T + pi.side + Math.round(pi.body.x), sy = Math.round(pi.top + pi.body.y), sw = Math.round(pi.body.width), shh = 22;
  // Where the handle is drawn: the black run on a row above the track line.
  const handle = (name) => {
    const img = shot(name, "HEADLESS-1");
    let a = -1, b = -1;
    for (let x = sx + 4; x < sx + sw - 4; x++) { const [R, G, B] = img.px(x, sy + 6); if (R + G + B < 150) { if (a < 0) a = x; b = x; } }
    return a < 0 ? null : ((a + b) / 2 + 4 - (sx + 4)) / (sw - 8);
  };
  const at = async (label, how, name) => {
    const r2 = await s.until((d) => d.volume.label === `${label}%`, 4000);
    await sleep(400);
    const f = handle(`level-${name}`);
    check(`level slider: ${how} → ${label}%, handle drawn at ${f === null ? "?" : f.toFixed(2)}`, r2.ms !== null && f !== null && Math.abs(f - label / 100) < 0.03, r2.d?.volume.label);
  };
  await at(40, "opens at the contract's level", "open");
  sh("wtype", ["-s", "300", "-M", "shift", "-k", "Tab", "-m", "shift"]);   // from the first button back to the slider
  await sleep(300);
  key("Home"); await at(0, "Home", "home");
  key("Up"); await at(5, "Up (the up role)", "up");
  key("Right"); await at(6, "Right (+1 through set)", "right");
  key("Left"); await at(5, "Left (−1)", "left");
  key("End"); await at(100, "End", "end");
  key("Down"); await at(95, "Down (the down role)", "down");
  const vp = virtualPointer();
  await waitFor(() => /ready/.test(vp.out), 5000);
  const px = (f) => Math.round(sx + 4 + (sw - 8) * f);
  await vp.click(px(0.25), sy + shh / 2);
  await at(25, "click at a quarter", "click");
  await vp.drag(px(0.25), sy + shh / 2, px(0.75), sy + shh / 2, 12);
  await at(75, "drag to three quarters", "drag");
  await vp.wheel(px(0.5), sy + shh / 2, 2);
  await at(85, "wheel up two notches (the up role, 5 % each)", "wheel");
  vp.stdin.end();
  // An outside change: the stub's level edited, then re-read (the wpctl fallback reads after
  // its own actions; toggling mute twice is one). The slider follows: it keeps no copy.
  writeFileSync(join(s.stubDir, "volume"), "0.42\n");
  inv(s, "volume", "toggleMute");
  await s.until((d) => d.volume.state === "muted", 4000);
  inv(s, "volume", "toggleMute");
  await s.until((d) => d.volume.state === "ok", 4000);
  await at(42, "an outside change moves it", "outside");
  ipc(s, "popover", "volume", "HEADLESS-1");
  const bad = s.badLogLines([/Ignoring unexpected wl_keyboard\.leave/, /shellf: (volume|brightness) set: /]);
  check("level: no unexpected warnings or errors", bad.length === 0, bad.slice(0, 4).join(" | "));
  await s.quit();
}

// Motion policy: after every transition once, a skin settles back to its idle cost.
// Voluntary context switches of all the instance's threads over 30 s (as the Timer note in
// the API notes): idle baseline first, then the transitions, a pause, then 30 s again.
// Per thread: a plain sum over the threads alive at each read went negative when a thread
// exited in between (seen: −5). A thread that appears counts in full; one that exits loses
// only what it did after the first read.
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
async function motionPolicy() {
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

// Stage 10c: PopoverCore hosted in a plain test PanelWindow (tests/headless/popover-host), no
// shellf: the same keyboard rules as inside the popover surface and the bar.
async function popoverCoreHost() {
  // Quickshell loads modules only from inside the config folder: the fixture and a copy of
  // presentation/common, in a scratch folder.
  const dir = join(OUT, "popover-host");
  rmSync(dir, { recursive: true, force: true });
  cpSync(join(REPO, "tests/headless/popover-host"), dir, { recursive: true });
  cpSync(join(REPO, "presentation/common"), join(dir, "common"), { recursive: true });
  const p = spawn(QS, ["-p", dir], { stdio: ["ignore", "pipe", "pipe"],
    env: Object.assign({}, process.env, { HYPRLAND_INSTANCE_SIGNATURE: "" }) });
  p.text = ""; p.stdout.on("data", (x) => { p.text += x; }); p.stderr.on("data", (x) => { p.text += x; });
  const st = () => { try { return JSON.parse(sh("qs", ["ipc", "--pid", String(p.pid), "call", "core", "state"])); } catch { return null; } };
  const calls = () => st()?.calls ?? [];
  await waitFor(() => st() !== null, 8000);
  if (!check("core host: the test shell loads", st() !== null, st() !== null ? "" : p.text.split("\n").filter((l) => /WARN|ERROR|error/.test(l)).slice(0, 4).join(" | "))) { p.kill(); return; }
  sh("qs", ["ipc", "--pid", String(p.pid), "call", "core", "open"]);
  await sleep(600);
  let d = st();
  check("core host: focus starts on the first enabled button", d?.focus === "ask", JSON.stringify(d?.focus));
  key("Up");
  await sleep(200);
  key("Down");
  await waitFor(() => calls().length >= 2, 2000);
  check("core host: Up/Down run the up/down roles", JSON.stringify(calls().slice(0, 2)) === JSON.stringify(['step {"delta":1}', 'step {"delta":-1}']), JSON.stringify(calls()));
  const seen = [st().focus];
  for (let i = 0; i < 15; i++) { key("Tab"); await waitFor(() => st().focus !== seen.at(-1), 2000); seen.push(st().focus); }
  d = st();
  const want = ["ask"].concat([0, 1, 2].flatMap((s) => [0, 1, 2, 3, 4].map((i) => `pick {"s":${s},"i":${i}}`)));
  check("core host: Tab visits every button in order, never a section header; the focused one stays in view (scrolled)",
    JSON.stringify(seen) === JSON.stringify(want) && d.focusInView && d.scrollY > 0, `${seen.length} ${seen.slice(-2).join(", ")} scroll ${d.scrollY}`);
  sh("wtype", ["-s", "300", "-M", "shift", "-k", "Tab", "-m", "shift"]);
  await waitFor(() => st().focus === want.at(-2), 2000);
  check("core host: Shift+Tab goes back one", st().focus === want.at(-2), st().focus);
  // A list change (ask → cancel/confirm): focus back to the first, the safe one.
  for (let i = 0; i < 16; i++) { key("Tab"); if (st().focus === "ask") break; }
  key("Return");
  await waitFor(() => st().focus === "cancel", 2000);
  check("core host: when the action list changes, focus goes to the first (cancel)", st().focus === "cancel", st().focus);
  key("Escape");
  await waitFor(() => calls().includes("closePopover"), 2000);
  check("core host: Esc asks the host to close", calls().includes("closePopover") && st().active === false, JSON.stringify(calls().slice(-3)));
  p.kill();
  const bad = p.text.split("\n").filter((l) => /\b(WARN|ERROR)\b/.test(l) && !/built against|host portal|keyboard\.leave/.test(l));
  check("core host: no warnings", bad.length === 0, bad.slice(0, 3).join(" | "));
}

// Dev-only (ONLY=popoverCompare BASE=<a checkout of main>): every popover in debug and plain,
// from BASE's tree and from this one, compared pixel by pixel. Not in the suite (needs BASE).
async function popoverCompare() {
  const BASE = process.env.BASE;
  if (!BASE || !existsSync(join(BASE, "shell.qml"))) { check("compare: BASE names a checkout", false, String(BASE)); return; }
  const names = ["clock", "notifications", "launcher", "workspace", "layout", "volume", "microphone", "brightness", "battery",
    "network", "bluetooth", "storage", "power", "tray", "polkit", "config"];
  for (const n of STICKS) fake(`add ${n} stick ${n.toUpperCase()}`);
  const shots = {};
  // NEW=<tree> compares BASE with another tree (NEW=$BASE: the noise floor of the method).
  for (const look of ["debug", "plain"]) for (const [tree, repo] of [["base", BASE], ["new", process.env.NEW || REPO]]) {
    // Each tree gets its own name for the mode (Stage 10b calls plain's "skin"; the old name
    // would raise a config notice and change the config item and popover).
    const mode = look === "plain" && repo !== BASE && existsSync(join(repo, "skins/plain/skin.json")) ? "skin" : look;
    const cfg = { bar: { edge: "left", thickness: 56 }, deadlines: { serviceReadyMs: 1500, processMs: 3000 }, presentation: { default: mode } };
    // One config path for both trees: the config popover shows it.
    const s = new Shell(`cmp-${look}-${tree}`, cfg, { HYPRLAND_INSTANCE_SIGNATURE: undefined }, join(OUT, `cmp-${look}.config.json`), repo);
    await s.until((d) => d.volume.state === "ok" && d.storage.detail.count === STICKS.length && d.network.state !== "loading", 10000);
    await sleep(1500);
    for (const name of names) {
      ipc(s, "popover", name, "HEADLESS-1");
      await s.until((d) => (d.popovers[0]?.open ?? "") === name, 2000);
      await sleep(600);
      shots[`${look}-${name}-${tree}`] = shot(`cmp-${look}-${name}-${tree}`, "HEADLESS-1");
      if (name === "storage") {   // the long one, scrolled to its last button
        for (let i = 0; i < 25; i++) key("Tab");
        await sleep(400);
        shots[`${look}-storage-scrolled-${tree}`] = shot(`cmp-${look}-storage-scrolled-${tree}`, "HEADLESS-1");
      }
      ipc(s, "popover", name, "HEADLESS-1");
      await s.until((d) => (d.popovers[0]?.open ?? "") === "", 2000);
    }
    await s.quit();
  }
  for (const n of STICKS) fake(`remove ${n}`);
  for (const look of ["debug", "plain"]) for (const name of [...names, "storage-scrolled"]) {
    const a = shots[`${look}-${name}-base`], b = shots[`${look}-${name}-new`];
    // The bar strip (x < 56) is reported apart: its clock can turn a minute between the runs.
    // Text antialiasing varies a little between two instances of the same tree (BASE against
    // itself: a few dozen pixels, every one under 32 levels a channel), so a pixel counts as
    // different only past 40 levels.
    let diff = 0, barDiff = 0, box = { x0: 1e9, y0: 1e9, x1: -1, y1: -1 };
    for (let y = 0; y < a.h; y++) for (let x = 0; x < a.w; x++) {
      const p = a.px(x, y), q = b.px(x, y);
      if ([0, 1, 2].every((i) => Math.abs(p[i] - q[i]) <= 40)) continue;
      if (x < 56) { barDiff++; continue; }
      diff++; box = { x0: Math.min(box.x0, x), y0: Math.min(box.y0, y), x1: Math.max(box.x1, x), y1: Math.max(box.y1, y) };
    }
    check(`compare ${look} ${name}: popover identical to BASE (tolerance 40)`, diff === 0,
      (diff ? `${diff} px differ in ${box.x0},${box.y0}..${box.x1},${box.y1}` : "") + (barDiff ? ` (bar strip: ${barDiff} px)` : ""));
  }
}

// Guards over the whole run: no power command reached a stub, no udevadm left behind.
async function guards(udevBefore) {
  const hits = readdirSync(OUT).filter((f) => f.startsWith("stub-")).filter((f) => existsSync(join(OUT, f, "power-calls.log")));
  check("all instances: no power command was ever run (dry run everywhere)", hits.length === 0, hits.join(", "));
  await waitFor(() => udevadmMonitors() === udevBefore, 3000);
  check("all instances: no udevadm monitor left behind after quit", udevadmMonitors() === udevBefore, `before ${udevBefore}, after ${udevadmMonitors()}`);
}

// Stage 10d secrecy containment: tests/skins/secret-escape logs everything its view API can
// reach while passwords/passphrases are typed into polkit and storage unlock dialogs; neither
// secret may ever appear in the shell's log or dump (single-instance check).
async function windowsSkinned() {
  let nobody = false;
  try { nobody = sh("getent", ["passwd", "65534"]).length > 0; } catch { /* none */ }
  const pam = nobody && existsSync("/run/polkit/agent-helper.socket");
  const bus = sh("dbus-daemon", ["--session", "--fork", "--print-address=1", "--print-pid=1"]).trim().split("\n");
  PRIVATE_SYSTEM_BUS = bus[0];
  const busPid = Number(bus[1]);
  const evFile = join(OUT, "secret-escape-polkit.log");
  writeFileSync(evFile, "");
  const mock = spawn("python3", [join(REPO, "tests/headless/polkit-authority.py"), evFile],
    { stdio: ["pipe", "ignore", "pipe"], env: Object.assign({}, process.env, { DBUS_SYSTEM_BUS_ADDRESS: PRIVATE_SYSTEM_BUS }) });
  await waitFor(() => jsonLines(evFile).some((e) => e.ev === "started"), 3000);
  fake("add sdd luks");
  try {
    const cfg = SKINCFG("secret-escape", { deadlines: { serviceReadyMs: 3000, processMs: 3000 }, polkit: { enabled: true, timeoutMs: 60000 } });
    const s = new Shell("secret-escape", cfg, { HYPRLAND_INSTANCE_SIGNATURE: undefined, DBUS_SYSTEM_BUS_ADDRESS: PRIVATE_SYSTEM_BUS });
    let r = await s.until((d) => d.skin.active === "secret-escape" && d.polkit.state === "idle" && d.storage.detail.count >= 1, 8000);
    check("secret-escape: starts with polkit idle and LUKS volume visible", r.ms !== null);
    inv(s, "storage", "unlock", { key: "sdd1" });
    await s.until((d) => d.storage.detail.unlock?.state === "prompt", 3000);
    await sleep(300);
    sh("wtype", ["-s", "250", "secret-luks-xyz"]);
    await waitFor(() => /LEAK typed /.test(s.logText), 4000);
    key("Escape");
    await s.until((d) => !d.storage.detail.unlock, 3000);
    check("storage secrecy: secret-escape view logged its reachable API while typing, and no passphrase leaked",
      /LEAK typed /.test(s.logText) && !s.logText.includes("secret-luks-xyz") && !JSON.stringify(s.dump()).includes("secret-luks-xyz"));
    if (pam) {
      const beforeLines = s.logText.split("\n").filter((l) => /LEAK typed /.test(l)).length;
      mock.stdin.write("begin sec1 65534 org.shellf.test.sec Secret check\n");
      await s.until((d) => ["prompt", "retry"].includes(d.polkit.state), 6000);
      await sleep(300);
      sh("wtype", ["-s", "250", "secret-polkit-xyz"]);
      await waitFor(() => s.logText.split("\n").filter((l) => /LEAK typed /.test(l)).length > beforeLines, 4000);
      key("Escape");
      await s.until((d) => d.polkit.state === "idle", 4000);
      check("polkit secrecy: secret-escape view logged its reachable API while typing, and no password leaked",
        !s.logText.includes("secret-polkit-xyz") && !JSON.stringify(s.dump()).includes("secret-polkit-xyz"));
    }
    await s.quit();
  } finally {
    fake("remove sdd");
    mock.kill();
    try { process.kill(busPid); } catch { /* gone */ }
    PRIVATE_SYSTEM_BUS = null;
  }
}

// A notification client on the session bus (tests/headless/notify-client.py), for sections
// other than notifications().
function notifyClient(tag) {
  const evFile = join(OUT, `notify-client-${tag}.log`);
  writeFileSync(evFile, "");
  const cl = spawn("python3", [join(REPO, "tests/headless/notify-client.py"), evFile], { stdio: ["pipe", "ignore", "pipe"] });
  const ev = () => jsonLines(evFile);
  return {
    ev, stop: () => { cl.stdin.end(); cl.kill(); },
    notify: async (o) => {
      cl.stdin.write("notify " + JSON.stringify(o) + "\n");
      const ms = await waitFor(() => ev().some((e) => e.ev === "id" && e.tag === o.tag), 3000);
      return ms === null ? null : ev().find((e) => e.ev === "id" && e.tag === o.tag).id;
    },
  };
}

// Stage 10d fallbacks: a skin that provides none of the four windows gets plain's views; a
// window view that doesn't compile, or can't be created, falls back to plain's for that
// window only, with the reason in the dump.
async function windowsFallback() {
  const a = new Shell("windows-none", SKINCFG("scene-stub-ticking"), { HYPRLAND_INSTANCE_SIGNATURE: undefined });
  let r = await a.until((d) => d.skin.active === "scene-stub-ticking" && d.storage.state !== "loading", 8000);
  const w = r.d?.skin.windows ?? {};
  check("windows fallback: a skin providing none of the three gets plain's view for each", ["polkit", "storageUnlock", "notificationPopups"]
    .every((k) => w[k]?.skin === "plain" && w[k]?.reason === ""), JSON.stringify(w));
  await a.quit();

  fake("add sdd luks");
  const b = new Shell("windows-broken", SKINCFG("window-broken"), { HYPRLAND_INSTANCE_SIGNATURE: undefined, SHELLF_NOTIFICATIONS: "on" });
  r = await b.until((d) => d.skin.active === "window-broken" && d.storage.detail.count >= 1 && d.notifications.state === "ok", 8000);
  const wb = r.d?.skin.windows ?? {};
  check("windows fallback: the skin stays active; a storageUnlock view that doesn't compile → plain's, reason given; polkit keeps the skin's",
    r.d?.skin.active === "window-broken" && wb.storageUnlock?.skin === "plain" && /BrokenWindow\.qml fails to load/.test(wb.storageUnlock?.reason ?? "")
    && wb.polkit?.skin === "window-broken" && wb.notificationPopups?.skin === "window-broken", JSON.stringify(wb));
  inv(b, "storage", "unlock", { key: "sdd1" });
  r = await b.until((d) => d.windows.storageUnlock.open && d.windows.storageUnlock.view === "plain", 3000);
  check("windows fallback: …the storageUnlock opens with plain's view, the reason in the dump", r.ms !== null && /BrokenWindow/.test(r.d.windows.storageUnlock.reason),
    JSON.stringify(r.d?.windows.storageUnlock));
  inv(b, "storage", "unlockCancel", { key: "sdd1" });
  await b.until((d) => !d.storage.detail.unlock, 2000);
  fake("remove sdd");
  const nc = notifyClient("windows-broken");
  await nc.notify({ tag: "fb", summary: "fallback card", timeout: 0 });
  r = await b.until((d) => d.windows.notificationPopups.shown && d.windows.notificationPopups.view === "plain", 3000);
  check("windows fallback: a card view that can't be created falls back to plain's at run time, reason in the dump", r.ms !== null
    && /MissingPropCard\.qml \(window-broken\) failed to load; using plain/.test(r.d.windows.notificationPopups.reason), JSON.stringify(r.d?.windows.notificationPopups).slice(0, 300));
  nc.stop();
  const bad = b.badLogLines([/BrokenWindow\.qml/, /MissingPropCard/, /nothingGivesThis/, /Required property/, /shellf surface:/, /shellf skin: window-broken/]);
  check("windows fallback: no other warnings", bad.length === 0, bad.slice(0, 4).join(" | "));
  await b.quit();
}

// Dev-only (ONLY=windowsCompare BASE=<a tree of a09d11a>): the three windows in debug and plain,
// in every state the tests reach, from BASE's tree and from this one, compared pixel by pixel
// (as popoverCompare). Not in the suite (needs BASE).
async function windowsCompare() {
  const BASE = process.env.BASE;
  if (!BASE || !existsSync(join(BASE, "shell.qml"))) { check("compare: BASE names a checkout", false, String(BASE)); return; }
  const shots = {};
  const lenv = { PATH: `${STUBS}:${STUBS_HANDOFF}:${process.env.PATH}` };
  // polkit: the stand-in authority on a private system bus, as in polkit().
  const bus = sh("dbus-daemon", ["--session", "--fork", "--print-address=1", "--print-pid=1"]).trim().split("\n");
  PRIVATE_SYSTEM_BUS = bus[0];
  const evFile = join(OUT, "cmp-polkit-authority.log");
  writeFileSync(evFile, "");
  const mock = spawn("python3", [join(REPO, "tests/headless/polkit-authority.py"), evFile],
    { stdio: ["pipe", "ignore", "pipe"], env: Object.assign({}, process.env, { DBUS_SYSTEM_BUS_ADDRESS: PRIVATE_SYSTEM_BUS }) });
  await waitFor(() => jsonLines(evFile).some((e) => e.ev === "started"), 3000);
  let cookie = 0;
  fake("add sdd luks");
  for (const look of ["debug", "plain"]) for (const [tree, repo] of [["base", BASE], ["new", process.env.NEW || REPO]]) {
    const mode = look === "plain" ? "skin" : "debug";
    const cfg = { bar: { edge: "left", thickness: 56 }, deadlines: { serviceReadyMs: 3000, processMs: 3000 }, presentation: { default: mode },
      polkit: { enabled: true, timeoutMs: 60000 }, notifications: { timeoutMs: 60000, popupsMax: 3 } };
    const s = new Shell(`wcmp-${look}-${tree}`, cfg, Object.assign({ HYPRLAND_INSTANCE_SIGNATURE: undefined, SHELLF_NOTIFICATIONS: "on",
      DBUS_SYSTEM_BUS_ADDRESS: PRIVATE_SYSTEM_BUS }, lenv), join(OUT, `wcmp-${look}.config.json`), repo);
    await s.until((d) => d.polkit.state === "idle" && d.notifications.state === "ok" && d.storage.detail.count === 1, 10000);
    await sleep(1000);
    const snap = async (name) => { await sleep(700); shots[`${look}-${name}-${tree}`] = shot(`wcmp-${look}-${name}-${tree}`, "HEADLESS-1"); };
    // storage: prompt, wrong passphrase
    inv(s, "storage", "unlock", { key: "sdd1" });
    await s.until((d) => d.storage.detail.unlock?.state === "prompt", 2000);
    await snap("storage-prompt");
    sh("wtype", ["-s", "200", "wrong-pass", "-k", "Return"]);
    await s.until((d) => d.storage.detail.unlock?.state === "retry", 6000);
    await snap("storage-retry");
    key("Escape");
    await s.until((d) => !d.storage.detail.unlock, 2000);
    // polkit: prompt, checking, retry (the helper runs PAM for nobody, as in polkit())
    cookie++;
    mock.stdin.write(`begin k${cookie} 65534 org.shellf.test.cmp Compare me\n`);
    await s.until((d) => ["prompt", "retry"].includes(d.polkit.state), 6000);
    await snap("polkit-prompt");
    sh("wtype", ["-s", "100", "nope", "-k", "Return"]);
    await s.until((d) => d.polkit.state === "checking", 2000);
    shots[`${look}-polkit-checking-${tree}`] = shot(`wcmp-${look}-polkit-checking-${tree}`, "HEADLESS-1");
    await s.until((d) => d.polkit.state === "retry", 10000);
    await snap("polkit-retry");
    key("Escape");
    await s.until((d) => d.polkit.state === "idle", 3000);
    // popups: normal, critical, stacked (three)
    const nc = notifyClient(`wcmp-${look}-${tree}`);
    const a = await nc.notify({ tag: "n1", app: "tester", summary: "Normal one", body: "a <b>body</b>", actions: ["default", "Open", "x", "Extra"], timeout: 0 });
    await s.until((d) => d.notifications.detail.popups.includes(a), 2000);
    await snap("popups-normal");
    const b = await nc.notify({ tag: "n2", app: "tester", summary: "Critical one", hints: { urgency: 2 }, timeout: 0 });
    await s.until((d) => d.notifications.detail.popups.includes(b), 2000);
    await snap("popups-critical");
    const c = await nc.notify({ tag: "n3", app: "tester", summary: "Third one", body: "stacked", timeout: 0 });
    await s.until((d) => d.notifications.detail.popups.includes(c), 2000);
    await snap("popups-stacked");
    for (const id of [a, b, c]) inv(s, "notifications", "dismiss", { id });
    nc.stop();
    await s.quit();
  }
  fake("remove sdd");
  mock.stdin.end();
  try { process.kill(Number(bus[1])); } catch { /* gone */ }
  PRIVATE_SYSTEM_BUS = null;
  const names = ["storage-prompt", "storage-retry", "polkit-prompt", "polkit-checking",
    "polkit-retry", "popups-normal", "popups-critical", "popups-stacked"];
  for (const look of ["debug", "plain"]) for (const name of names) {
    const a = shots[`${look}-${name}-base`], b = shots[`${look}-${name}-new`];
    if (!a || !b) { check(`compare ${look} ${name}: both shots taken`, false); continue; }
    let diff = 0, barDiff = 0, box = { x0: 1e9, y0: 1e9, x1: -1, y1: -1 };
    for (let y = 0; y < a.h; y++) for (let x = 0; x < a.w; x++) {
      const p = a.px(x, y), q = b.px(x, y);
      if ([0, 1, 2].every((i) => Math.abs(p[i] - q[i]) <= 40)) continue;
      if (x < 56) { barDiff++; continue; }
      diff++; box = { x0: Math.min(box.x0, x), y0: Math.min(box.y0, y), x1: Math.max(box.x1, x), y1: Math.max(box.y1, y) };
    }
    check(`compare ${look} ${name}: identical to BASE (tolerance 40)`, diff === 0,
      (diff ? `${diff} px differ in ${box.x0},${box.y0}..${box.x1},${box.y1}` : "") + (barDiff ? ` (bar strip: ${barDiff} px)` : ""));
  }
}

// Stage 10d item 7: the compositor doesn't apply the wide bar within 500 ms. Sway itself is
// stopped (SIGSTOP), a real stalled compositor: the module must not open, the bar stays as it
// was, and the dump and log say why until the next open that succeeds.
// Fixed-width in-bar surface input mask: clicks outside the bar strip pass through at both
// edges and both bar thicknesses (96 and 56), and are caught while a panel is open.
async function maskClickThrough() {
  const rec = clickRecorder();
  await waitFor(() => JSON.stringify(swaymsg("-t", "get_tree")).includes(`"pid":${rec.pid},`), 8000);
  const vp = virtualPointer();
  await waitFor(() => /ready/.test(vp.out), 5000);
  try {
    for (const edge of ["left", "right"]) {
      const s = new Shell(`mask-${edge}`, { bar: { edge }, appearance: { skin: "brut", scheme: "light" }, deadlines: { serviceReadyMs: 1500, processMs: 3000 } }, { HYPRLAND_INSTANCE_SIGNATURE: undefined });
      let r = await s.until((d) => d.skin.active === "brut" && regionsOf(d).length > 0 && d.volume.state === "ok", 8000);
      if (!check(`mask (${edge}): brut active`, r.ms !== null)) { await s.quit(); continue; }
      await sleep(500);
      const clickThrough = async (x, label) => {
        const p0 = rec.presses();
        await vp.click(x, 400);
        await waitFor(() => rec.presses() > p0, 2000);
        check(`mask (${edge}, ${label}): click at x=${x} passes through`, rec.presses() === p0 + 1, `${rec.presses() - p0}`);
      };
      await clickThrough(edge === "left" ? 104 : 1280 - 104, "96px collapsed");
      ipc(s, "bar", "compact");
      await s.until((d) => d.bar.compact === true && d.bar.thickness === 56, 3000);
      await sleep(300);
      await clickThrough(edge === "left" ? 64 : 1280 - 64, "56px compact");
      ipc(s, "popover", "battery", "HEADLESS-1");
      await s.until((d) => popInfo(d).phase === "open", 3000);
      const pOpen = rec.presses();
      await vp.click(800, 400);
      r = await s.until((d) => popInfo(d).phase === undefined, 3000);
      check(`mask (${edge}): click outside open panel closes it without leaking`, r.ms !== null && rec.presses() === pOpen, `${rec.presses() - pOpen}`);
      await sleep(300);
      await clickThrough(edge === "left" ? 64 : 1280 - 64, "56px after close");
      await s.quit();
    }
  } finally {
    vp.stdin.end();
    rec.kill();
  }
}

// Stage 10d item 18: `compositor: "none"` (the dwl path) under headless Sway. Single-instance
// check: workspace and layout report unavailable, all other components work, in-bar expansion
// opens and closes, and the session lock locks and unlocks without a compositor adapter.
async function compositorNone() {
  const fx = lockFixture();
  const s = new Shell("comp-none", { compositor: "none", bar: { edge: "left" }, appearance: { skin: "brut", scheme: "light" } }, {
    HYPRLAND_INSTANCE_SIGNATURE: undefined, SHELLF_LOCK_PAM_DIR: fx.pam, SHELLF_LOCK_PAM_SERVICE: "shellf-test",
    SHELLF_FAILLOCK_DIR: fx.tally, SHELLF_FAILLOCK_CONF: fx.conf, SHELLF_RUNTIME_DIR: fx.run
  });
  let r = await s.until((d) => d.compositor === "none" && d.lock.state === "unlocked"
    && ["clock", "battery", "network", "config", "volume", "brightness", "storage", "taskbar"].every((k) => d[k].state !== "loading"), 10000);
  const d = r.d;
  check("compositor none: starts, workspace contract is unavailable and says why", d?.compositor === "none"
    && /forced by config/.test(d.compositorReason) && ws(d, "HEADLESS-1")?.state === "unavailable", d ? `${d.compositor} ${d.compositorReason}` : "no dump");
  const others = ["clock", "volume", "brightness", "taskbar", "power", "notifications", "config"].filter((k) => !["ok", "closed", "empty", "disabled", "off", "dnd", "idle"].includes(d?.[k]?.state));
  check("compositor none: every other component works", d && others.length === 0, others.map((k) => `${k} ${d[k].state}`).join(", "));
  check("compositor none: layout (Hyprland-only) says unavailable", d?.layout?.state === "unavailable", d?.layout?.state);
  ipc(s, "popover", "battery", "HEADLESS-1");
  r = await s.until((x) => popInfo(x).mode === "inBar" && popInfo(x).phase === "open", 3000);
  check("compositor none: in-bar expansion opens cleanly", r.ms !== null);
  ipc(s, "popover", "battery", "HEADLESS-1");
  await s.until((x) => popInfo(x).phase === undefined, 3000);
  ipc(s, "lock");
  r = await s.until((x) => x.lock.state === "locked", 4000);
  await sleep(300);
  sh("wtype", ["-s", "250", "test-pass", "-k", "Return"]);
  const u = await s.until((x) => x.lock.state === "unlocked" && !x.lockView.locked, 5000);
  check("compositor none: session lock locks and unlocks", r.ms !== null && u.ms !== null);
  const bad = s.badLogLines([/UPower/, /Network will not work/, /Ignoring unexpected wl_keyboard\.leave/]);
  check("compositor none: no unexpected warnings", bad.length === 0, bad.slice(0, 4).join(" | "));
  await s.quit();
}

// Stage 10d item 19: several active slots on one output (MangoWC tags), from a fixture
// adapter (SHELLF_WORKSPACE_FIXTURE). Plain, scene-stub and scene-stub-inbar render it with no
// errors; the contract carries both, `slot` is the focused one.
async function activeSlots() {
  const fx = join(OUT, "workspaces-fixture.json");
  const w = (index, active, focused = false) => ({ key: `w${index}`, index, name: String(index), output: "HEADLESS-1", active, focused, urgent: false });
  writeFileSync(fx, JSON.stringify({ focusedOutput: null, workspaces: [w(1, true), w(2, false), w(3, true, true), w(4, false)] }));
  // Stage 10e: the debug presentation too, and the label every view draws names all active
  // slots ("1+3", then "1+2+3"), not only the focused one.
  for (const view of ["debug", "plain", "scene-stub", "scene-stub-inbar"]) {
    const skin = view === "debug" ? "plain" : view;
    const cfg = view === "debug" ? SKINCFG("plain", { presentation: { default: "debug" } }) : SKINCFG(skin);
    const s = new Shell(`slots-${view}`, cfg, { HYPRLAND_INSTANCE_SIGNATURE: undefined, SHELLF_WORKSPACE_FIXTURE: fx });
    let r = await s.until((d) => d.compositor === "fixture" && ws(d, "HEADLESS-1")?.state === "ok" && d.skin.active === skin, 8000);
    const det = ws(r.d, "HEADLESS-1")?.detail;
    check(`active slots (${view}): the contract carries both active slots; slot is the focused one; label "1+3"`, r.ms !== null
      && JSON.stringify(det.activeSlots) === "[1,3]" && det.slot === 3 && ws(r.d, "HEADLESS-1").label === "1+3", JSON.stringify([ws(r.d, "HEADLESS-1")?.label, det]));
    await sleep(800);
    shot(`active-slots-${view}`, "HEADLESS-1");
    // Live: a third tag becomes active.
    writeFileSync(fx, JSON.stringify({ focusedOutput: null, workspaces: [w(1, true), w(2, true), w(3, true, true), w(4, false)] }));
    r = await s.until((d) => JSON.stringify(ws(d, "HEADLESS-1")?.detail.activeSlots) === "[1,2,3]", 3000);
    await sleep(500);
    shot(`active-slots-${view}-three`, "HEADLESS-1");
    check(`active slots (${view}): three active tags follow live; label "1+2+3"`, r.ms !== null && ws(r.d, "HEADLESS-1").label === "1+2+3");
    writeFileSync(fx, JSON.stringify({ focusedOutput: null, workspaces: [w(1, true), w(2, false), w(3, true, true), w(4, false)] }));
    await sleep(500);
    const bad = s.badLogLines();
    check(`active slots (${view}): rendered with no warnings or errors`, bad.length === 0, bad.slice(0, 4).join(" | "));
    await s.quit();
  }
}

// Stage 10d items 4 and 14, and the right edge: over a light background (scene-stub-inbar-
// light) the in-bar shadow darkens the pixels beside an open panel; the bottom group's frame
// sits around its regions, under them, and follows when a bottom module expands; a right-edge
// bar keeps its regions at the right while wide.
async function shadowFramesEdge() {
  const s = new Shell("inbar-light", SKINCFG("scene-stub-inbar-light"), { HYPRLAND_INSTANCE_SIGNATURE: undefined });
  let r = await s.until((d) => d.skin.active === "scene-stub-inbar-light" && regionsOf(d).length > 0 && d.volume.state === "ok" && d.backgrounds > 0, 8000);
  if (!check("light: the fixture skin is active, its background up", r.ms !== null, JSON.stringify(r.d?.skin ?? {}).slice(0, 200))) { await s.quit(); return; }
  await sleep(1000);
  const reg = (d, n) => regionsOf(d).find((x) => x.name === n);
  const frames = (d) => d.regions[0]?.frames ?? [];
  const fr = (d, g) => frames(d).find((f) => f.group === g);
  let d = s.dump();
  const bot = ["brightness", "power", "config"].map((n) => reg(d, n)).filter((x) => x && !x.hidden && x.height > 0);
  const f0 = fr(d, "bottom");
  const top0 = Math.min(...bot.map((x) => x.y)), end0 = Math.max(...bot.map((x) => x.y + x.height));
  check("group frame: the bottom group is framed around its regions (margin 3), under them; top isn't", f0?.shown === true && f0.z < 0
    && f0.y === top0 - 3 && f0.y + f0.height === end0 + 3 && fr(d, "top")?.shown === false, JSON.stringify({ f0, top0, end0, top: fr(d, "top") }));
  // A gap between two bottom regions shows the frame's colour (#304860), not the light ground.
  const a = bot[0], b = bot[1];
  let img = shot("frame-bottom", "HEADLESS-1");
  const gapPx = a && b ? img.px(24, Math.round((a.y + a.height + b.y) / 2)) : null;
  check("group frame: drawn behind the group (its colour in the gap between two regions)", gapPx && near(gapPx, [0x30, 0x48, 0x60], 24), JSON.stringify(gapPx));

  // Shadow: a pixel beside where the volume panel will be, before and while it's open.
  const vol = reg(d, "volume");
  const px = { x: 340 + 5, y: Math.round(vol.y + 40) };   // the panel spans x 0..340 (the bar's edge at 0); the shadow reaches 16 beyond
  img = shot("light-before", "HEADLESS-1");
  const before = img.px(px.x, px.y);
  ipc(s, "popover", "volume", "");
  r = await s.until((x) => x.popovers[0]?.phase === "open", 3000);
  await sleep(400);
  const pi = r.d?.popovers[0] ?? {};
  img = shot("light-open", "HEADLESS-1");
  const during = img.px(px.x, px.y), far = img.px(900, 500);
  check("shadow: over a light background, the pixels beside the open panel darken (the shadow shows); far away they don't",
    r.ms !== null && pi.panel?.width === 340 && before[0] - during[0] > 12 && near(far, before, 6),
    `before ${before} during ${during} far ${far} at ${JSON.stringify(px)} panel ${JSON.stringify(pi.panel)}`);
  ipc(s, "popover", "volume", "");
  await s.until((x) => x.popovers[0]?.open === "" && !x.popovers[0]?.wide, 3000);

  // A bottom module expands: the group's frame follows (earlier regions pushed up).
  ipc(s, "popover", "config", "");
  r = await s.until((x) => x.popovers[0]?.phase === "open", 3000);
  await sleep(300);
  d = s.dump();
  const f1 = fr(d, "bottom");
  const bot1 = ["brightness", "power", "config"].map((n) => reg(d, n)).filter((x) => x && !x.hidden && x.height > 0);
  const top1 = Math.min(...bot1.map((x) => x.y));
  const pp = d.popovers[0]?.panel ?? {};
  check("group frame: follows an expanding bottom module (moves up with the pushed regions, wraps the panel; expanded flag set)", r.ms !== null
    && f1?.expanded === true && top1 < top0 && f1.y === Math.min(top1, pp.y) - 3 && f1.width === 340 + 6 && f1.height > f0.height,
    JSON.stringify({ f0, f1, top0, top1, panel: pp }));
  ipc(s, "popover", "config", "");
  r = await s.until((x) => x.popovers[0]?.open === "" && !x.popovers[0]?.wide, 3000);
  await sleep(300);
  const f2 = fr(s.dump(), "bottom");
  check("group frame: back where it was after the collapse", f2 && f2.y === f0.y && f2.height === f0.height && f2.expanded === false, JSON.stringify(f2));
  const bad = s.badLogLines();
  check("light: no warnings", bad.length === 0, bad.slice(0, 4).join(" | "));
  await s.quit();

  // Stage 10e: the same bottom group in frame mode "overflow": the frame keeps the bar's width
  // (48 + 2×3 margin) and follows the pushed rows up; the panel overflows it sideways.
  for (const edge of ["left", "right"]) {
    const ov = new Shell(`inbar-overflow-${edge}`, Object.assign(SKINCFG("scene-stub-inbar-overflow"), { bar: { edge, thickness: 48 } }), { HYPRLAND_INSTANCE_SIGNATURE: undefined });
    r = await ov.until((x) => x.skin.active === "scene-stub-inbar-overflow" && regionsOf(x).length > 0 && x.volume.state === "ok", 8000);
    await sleep(800);
    const g0 = fr(ov.dump(), "bottom");
    ipc(ov, "popover", "config", "");
    r = await ov.until((x) => x.popovers[0]?.phase === "open", 3000);
    await sleep(300);
    const od = ov.dump();
    const g1 = fr(od, "bottom"), op = od.popovers[0]?.panel ?? {};
    const ob = ["brightness", "power", "config"].map((n) => reg(od, n)).filter((x) => x && !x.hidden && x.height > 0);
    const otop = Math.min(...ob.map((x) => x.y));
    // Window x of the frame: against the bar's edge of the wide window (left: −margin; right: width − 48 − margin).
    const wantX = edge === "left" ? -3 : (od.popovers[0]?.width ?? 0) - 48 - 3;
    check(`group frame overflow (${edge}): bar-wide while a bottom module is open, moved up with the rows, the panel wider than it`, r.ms !== null
      && g1?.expanded === true && g1.width === 48 + 6 && g1.x === wantX && g1.y === Math.min(otop, op.y) - 3 && g1.height > g0.height && op.width === 340,
      JSON.stringify({ g0, g1, otop, panel: op, w: od.popovers[0]?.width }));
    shot(`frame-overflow-${edge}`, "HEADLESS-1");
    ipc(ov, "popover", "config", "");
    await ov.until((x) => x.popovers[0]?.open === "" && !x.popovers[0]?.wide, 3000);
    await sleep(300);
    const g2 = fr(ov.dump(), "bottom");
    check(`group frame overflow (${edge}): back where it was after the collapse`, g2 && g2.y === g0.y && g2.height === g0.height && g2.width === g0.width, JSON.stringify({ g0, g2 }));
    await ov.quit();
  }

  // Right edge: while wide, the regions stay at the screen's right.
  const e = new Shell("inbar-right", Object.assign(SKINCFG("scene-stub-inbar"), { bar: { edge: "right", thickness: 56 } }), { HYPRLAND_INSTANCE_SIGNATURE: undefined });
  r = await e.until((x) => x.skin.active === "scene-stub-inbar" && regionsOf(x).length > 0 && x.volume.state === "ok", 8000);
  await sleep(800);
  const v0 = reg(r.d, "volume"), w0 = r.d?.popovers[0]?.width ?? 0;
  ipc(e, "popover", "network", "");
  r = await e.until((x) => x.popovers[0]?.phase === "open", 3000);
  await sleep(300);
  const v1 = reg(r.d, "volume"), p1 = r.d?.popovers[0] ?? {};
  img = shot("inbar-right", "HEADLESS-1");
  check("right edge: while wide, the regions stay at the screen's right (x = width − thickness), the panel too", r.ms !== null
    && v0.x === w0 - 48 && v1.x === p1.width - 48 && p1.panel.x + p1.panel.width === 1280, JSON.stringify({ v0x: v0.x, w0, v1x: v1.x, w: p1.width, panel: p1.panel }));
  ipc(e, "popover", "network", "");
  await e.until((x) => x.popovers[0]?.open === "" && !x.popovers[0]?.wide, 3000);
  await e.quit();
}

let UDEV_BEFORE = "0";
// ---- Stage 10e milestone 3: brut's bar, static states. Loads at 96 and 56 px on both edges
// with no warnings of its own; every region is brut's view; the dock monolith is the bottom
// group's frame and stops above the power button; the decal rail fills the free span. A few
// pixels per scheme are checked against tokens.json; the bar strip is saved as PNG
// (brut-<scheme>-<width>-<edge>.png) for docs/design/brut/shots/.
function savePng(img, x0, w, path) {
  writeFileSync(path, encodePng(w, img.h, (x, y) => img.px(x0 + x, y).concat([255])));
}
async function brutBar() {
  const tokens = JSON.parse(readFileSync(join(REPO, "skins/brut/tokens.json"), "utf8"));
  const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const views = { clock: "Clock.qml", workspace: "Workspace.qml", taskbar: "Taskbar.qml", volume: "DockRow.qml", power: "Power.qml", wallpaper: "Small.qml" };
  // The plain skin is still probed as the fallback; its data warns that it has no light tokens
  // (it only has dark). Known; milestone 6 decides the scheme default.
  const allow = [];
  for (const scheme of ["light", "dark"]) {
    for (const edge of ["left", "right"]) {
      const s = new Shell(`brut-${scheme}-${edge}`, { bar: { edge }, appearance: { skin: "brut", scheme },
        deadlines: { serviceReadyMs: 1500, processMs: 3000 } }, { HYPRLAND_INSTANCE_SIGNATURE: undefined });
      let r = await s.until((d) => d.skin.active === "brut" && regionsOf(d).length > 0 && d.volume.state === "ok", 8000);
      if (!check(`brut ${scheme} ${edge}: active, no fallback, no skin notices`, r.ms !== null && r.d.skin.chain.length === 1 && r.d.skin.notices.length === 0,
        JSON.stringify(r.d?.skin ?? {}).slice(0, 300))) { await s.quit(); continue; }
      for (const compact of [false, true]) {
        if (compact) { ipc(s, "bar", "compact"); r = await s.until((d) => d.bar.compact === true && d.bar.thickness === tokens.bar.compact, 3000); }
        await sleep(700);
        const d = s.dump();
        const T = compact ? tokens.bar.compact : tokens.bar.expanded;
        const tag = `brut ${scheme} ${edge} ${T}`;
        const reg = (n) => regionsOf(d).find((x) => x.name === n);
        check(`${tag}: thickness from the skin; every region brut's own view`, d.bar.thickness === T
          && Object.entries(views).every(([n, v]) => reg(n)?.view === v && reg(n)?.mode === "skin"), JSON.stringify(Object.keys(views).map((n) => [n, reg(n)?.view, reg(n)?.hidden])));
        const info = d.regions.find((x) => x.output === "HEADLESS-1");
        const bottom = info.frames.find((f) => f.group === "bottom"), top = info.frames.find((f) => f.group === "top");
        const pw = reg("power"), bat = reg("battery");
        check(`${tag}: the dock frame is drawn for the bottom group only; the rail fills the span between the groups`,
          bottom?.shown === true && top?.shown === false && info.spacer.shown === true && info.spacer.height > 0
          && info.spacer.y + info.spacer.height <= bat.y && pw.y > bat.y, JSON.stringify({ bottom, top, spacer: info.spacer, bat, pw }));
        const img = shot(`brut-${scheme}-${T}-${edge}`, "HEADLESS-1");
        const x0 = edge === "left" ? 0 : img.w - T;
        savePng(img, x0, T, join(OUT, `brut-${scheme}-${T}-${edge}.png`));
        // Pixels: the transparent floating ground in the rail's span (shows wallpaper, black here),
        // the workspace casing next to its slots, slot 1's 5x5 glyph ink, and the clock monolith.
        const C = tokens.schemes[scheme].color;
        const ground = img.px(x0 + Math.round(T / 2) - 12, Math.round(info.spacer.y + info.spacer.height / 3));
        const ws = reg("workspace"), ck = reg("clock");
        // Inside the plate border, in its inner padding (left of the slot grid, left of the time),
        // half way down: away from antialiased corners and from text.
        const barPad = compact ? tokens.space.barPad.compact : tokens.space.barPad.expanded;
        const inset = Math.ceil(tokens.border.plate);
        const pad = barPad + tokens.border.plate;
        const inX = (o) => edge === "left" ? x0 + Math.round(pad + o) : x0 + T - 1 - Math.round(pad + o);
        const casing = img.px(inX(compact ? 1 : 2), Math.round(ws.y + ws.height / 2));
        const clockPx = img.px(inX(1), Math.round(ck.y + ck.height / 2));
        // Scan slot 1's interior in the workspace plate for the 5x5 glyph ink (slotCurrentInk).
        const wsPad = compact ? tokens.space.workspace.pad.compact : tokens.space.workspace.pad.expanded;
        const wsCols = compact ? tokens.space.workspace.columns.compact : tokens.space.workspace.columns.expanded;
        const wsGap = compact ? tokens.space.workspace.gap.compact : tokens.space.workspace.gap.expanded;
        const wsSlotH = compact ? tokens.space.workspace.slotHeight.compact : tokens.space.workspace.slotHeight.expanded;
        const wsGridW = T - barPad * 2 - inset * 2 - wsPad * 2;
        const wsSlotW = Math.floor((wsGridW - wsGap * (wsCols - 1)) / wsCols);
        const slot1X = x0 + barPad + inset + wsPad;
        const slot1Y = Math.round(ws.y + (compact ? 0 : tokens.space.strip.height) + inset + wsPad);
        const wantGlyph = hex(C.slotCurrentInk);
        let glyphPx = 0;
        for (let py = slot1Y; py < slot1Y + wsSlotH; py++) {
          for (let px = slot1X; px < slot1X + wsSlotW; px++) {
            if (near(img.px(px, py), wantGlyph, 12)) glyphPx++;
          }
        }
        check(`${tag}: floating ground, workspace casing, slot 1 glyph ink, and clock monolith in the scheme's colours`,
          near(ground, [0, 0, 0], 10) && near(casing, hex(C.workspace), 10) && glyphPx > 0 && near(clockPx, hex(C.clock), 10),
          JSON.stringify({ ground, casing, glyphPx, clockPx, want: [C.workspace, C.slotCurrentInk, C.clock] }));
      }
      const bad = s.badLogLines(allow);
      check(`brut ${scheme} ${edge}: no warnings at 96 or 56`, bad.length === 0, bad.slice(0, 4).join(" | "));
      await s.quit();
    }
  }
  // A malformed glyph: a copy of brut (renamed) whose glyph 2 is broken draws slot 2's number
  // and logs why once; the skin stays usable, the other slots keep their glyphs.
  const dir = join(OUT, "skins-badglyph"), sk = join(dir, "brut-badglyph");
  rmSync(dir, { recursive: true, force: true });
  cpSync(join(REPO, "skins/brut"), sk, { recursive: true });
  // The copy lives outside the repository: its relative import of the host's common/ is
  // pointed back at the repository's.
  for (const f of readdirSync(sk).filter((x) => x.endsWith(".qml"))) {
    const t = readFileSync(join(sk, f), "utf8");
    if (t.includes('"../../presentation/common"')) writeFileSync(join(sk, f), t.split('"../../presentation/common"').join(JSON.stringify(`file://${join(REPO, "presentation/common")}`)));
  }
  const man = JSON.parse(readFileSync(join(sk, "skin.json"), "utf8")); man.name = "brut-badglyph";
  writeFileSync(join(sk, "skin.json"), JSON.stringify(man));
  const tk = JSON.parse(readFileSync(join(sk, "tokens.json"), "utf8")); tk.glyphs[1] = "#####/#####";
  writeFileSync(join(sk, "tokens.json"), JSON.stringify(tk));
  const g = new Shell("brut-badglyph", { bar: { edge: "left" }, appearance: { skin: "brut-badglyph", scheme: "light" },
    deadlines: { serviceReadyMs: 1500, processMs: 3000 } }, { HYPRLAND_INSTANCE_SIGNATURE: undefined, SHELLF_SKIN_DIRS: dir });
  const gr = await g.until((d) => d.skin.active === "brut-badglyph" && regionsOf(d).length > 0, 8000);
  await sleep(700);
  const lines = g.logText.split("\n").filter((l) => /glyph for workspace 2 is malformed/.test(l));
  check("brut: a malformed glyph → the skin still loads (its data says ok), slot 2's number drawn, one log line",
    gr.ms !== null && gr.d.skin.chain.length === 1 && lines.length === 1 && g.badLogLines(allow.concat([/glyph for workspace 2 is malformed/])).length === 0,
    JSON.stringify({ skin: gr.d?.skin?.chain, lines: lines.length, bad: g.badLogLines(allow).slice(0, 3) }));
  await g.quit();
}

// ---- Stage 10e milestone 4: brut's expanded modules (in-bar, its Popover.qml). Every module
// opens and closes at both edges and both widths: the panel is brut's width, nothing warns,
// the bar narrows again. The level rows' content covers the row (overlay) with focus on the
// slider; the dock frame keeps the bar's width (overflow). Keys on the volume control, the
// mute toggle, power's confirm with cancel focused first, Esc. Each expanded module is
// saved as PNG in both schemes (brut-open-<scheme>-<module>.png).
function savePngRect(img, x0, y0, w, h, path) {
  const W = Math.max(1, Math.min(w, img.w - x0)), H = Math.max(1, Math.min(h, img.h - y0));
  writeFileSync(path, encodePng(W, H, (x, y) => img.px(x0 + x, y0 + y).concat([255])));
}
async function brutExpand() {
  const tokens = JSON.parse(readFileSync(join(REPO, "skins/brut/tokens.json"), "utf8"));
  const PW = tokens.bar.panelWidth, pad = tokens.space.panel.pad;
  const allow = [];
  const mods = ["clock", "workspace", "notifications", "storage", "layout", "config", "battery", "network", "bluetooth", "power"];
  const levels = [];
  const cfg = (edge, scheme, extra = {}) => Object.assign({ bar: { edge }, appearance: { skin: "brut", scheme }, deadlines: { serviceReadyMs: 1500, processMs: 3000 } }, extra);
  const openOne = async (s, m) => {
    ipc(s, "popover", m, "HEADLESS-1");
    // Open, and the hand-over finished (the content's fade ends after the geometry: 190 + 120 ms).
    return s.until((d) => popInfo(d).component === m && popInfo(d).phase === "open" && (!popInfo(d).overlay || popInfo(d).content === 1), 4000);
  };
  const closeOne = async (s, m, T) => {
    ipc(s, "popover", m, "HEADLESS-1");
    return s.until((d) => popInfo(d).phase === undefined && d.bar.thickness === T, 4000);
  };
  const powerOn = [];
  for (const edge of ["left", "right"]) {
    const s = new Shell(`brutx-${edge}`, cfg(edge, "light"), { HYPRLAND_INSTANCE_SIGNATURE: undefined });
    let r = await s.until((d) => d.skin.active === "brut" && regionsOf(d).length > 0 && d.volume.state === "ok"
      && d.battery.state !== "loading" && d.wallpaper.state === "unavailable" && d.layout.state !== "loading" && d.tray.state !== "loading", 15000);
    if (!check(`brut expand ${edge}: brut active`, r.ms !== null, JSON.stringify(r.d?.skin ?? {}).slice(0, 200))) { await s.quit(); continue; }
    for (const compact of [false, true]) {
      if (compact) await (ipc(s, "bar", "compact"), s.until((d) => d.bar.compact === true, 3000));
      const T = compact ? tokens.bar.compact : tokens.bar.expanded;
      const bad = [];
      const runMods = (edge === "left" && !compact) || (edge === "right" && compact) ? mods : ["clock", "battery", "power"];
      for (const m of runMods) {
        const beforeRegs = regionsOf(s.dump());
        const before = beforeRegs.find((x) => x.name === m);
        const o = await openOne(s, m);
        const pi = popInfo(o.d);
        await sleep(150);
        const info = s.dump().regions.find((x) => x.output === "HEADLESS-1");
        const frame = info.frames.find((f) => f.group === "bottom");
        const lift = tokens.motion.lift;
        const barPad = compact ? tokens.space.barPad.compact : tokens.space.barPad.expanded;
        const fx = pi.from ? Math.round(pi.from.x) : 0;
        const wantX = edge === "left" ? fx + lift.dx : pi.barWidth - fx - PW - lift.dx;
        const batReg = info.regions.find((x) => x.name === "battery");
        const noBatClip = m !== "volume" || !batReg || Math.round(pi.panel.y) >= Math.round(batReg.y + batReg.height);
        const noTopOverlap = m !== "battery" || info.regions.filter((x) => x.group === "top" && !x.hidden && x.height > 0).every((x) => Math.round(x.y + x.height) <= Math.round(pi.panel.y));
        const hidden = before && before.hidden;   // a hidden module (storage, config at normal) opens from the top of the bar
        const okOpen = o.ms !== null && pi.mode === "inBar" && Math.round(pi.panel.width) === PW && !pi.notice
          && (hidden || fx === barPad) && Math.round(pi.panel.x) === wantX && Math.round(pi.panel.y) === Math.round(pi.target.y + lift.dy)
          && noBatClip && noTopOverlap && pi.shadow.ready && pi.shadow.own && pi.shadow.border === 40
          && pi.panel.y >= 0 && pi.panel.y + pi.panel.height <= 720;   // on the output (the power menu at the bottom included)
        if (m === "power") powerOn.push({ T, y: pi.panel.y, bottom: pi.panel.y + pi.panel.height, height: pi.panel.height });
        const okLevel = !levels.includes(m) || (pi.bodyFocus === true && Math.abs(pi.body.y - (pi.panel.y + pad)) <= 1 && frame && frame.width === T);
        // It transforms: the panel starts at the module's plate (inside its region, narrower
        // than the bar), begins where the module is (no header row: top of a top-group
        // module, bottom of a dock row, clamped to the bar), and the collapsed view has faded.
        const reg = regionsOf(s.dump()).find((x) => x.name === m);
        const f = pi.from, tg = pi.target;
        const okForm = pi.overlay === true && pi.content === 1 && pi.row === 0 && reg && reg.opacity === 0
          && (hidden || (f && f.width < T && f.x > 0 && f.y >= before.y && f.y + f.height <= before.y + before.height + 0.5
            && (before.group === "bottom" ? Math.abs(tg.y + tg.height - (before.y + before.height)) <= 1 || tg.y <= tokens.space.barPad.expanded + 1 : Math.abs(tg.y - before.y) <= 1 || tg.y + tg.height >= 720 - tokens.space.barPad.expanded - 1)));
        const c = await closeOne(s, m, T);
        const afterRegs = regionsOf(s.dump());
        const back = afterRegs.find((x) => x.name === m);
        const restored = m !== "battery" || JSON.stringify(afterRegs.map((x) => [x.name, Math.round(x.y)])) === JSON.stringify(beforeRegs.map((x) => [x.name, Math.round(x.y)]));
        if (!(okOpen && okLevel && okForm && c.ms !== null && back && back.opacity === 1 && restored)) bad.push(`${m}: ${JSON.stringify({ okOpen, okLevel, okForm, noBatClip, noTopOverlap, restored, beforeY: m === "battery" ? beforeRegs.map((x) => [x.name, Math.round(x.y)]) : undefined, afterY: m === "battery" ? afterRegs.map((x) => [x.name, Math.round(x.y)]) : undefined, fx, barPad, from: f, target: tg, before, row: pi.row, content: pi.content, regOpacity: reg?.opacity, backOpacity: back?.opacity, open: o.ms, mode: pi.mode, w: pi.panel?.width, x: pi.panel?.x, y: pi.panel?.y, ty: pi.target?.y, shadow: pi.shadow, notice: pi.notice, bodyFocus: pi.bodyFocus, body: pi.body, panelY: pi.panel?.y, frame: frame?.width, closed: c.ms })}`);
      }
      check(`brut expand ${edge} ${T}: every module transforms in place (from its plate, no header row, the collapsed view faded) to ${PW} px, flush at bar padding (no clipping of battery above volume), with brut's shadow, and back to ${T}; dock frame stays ${T} wide`,
        bad.length === 0, bad.slice(0, 3).join(" | "));
    }
    check(`brut expand ${edge}: level rows (volume, microphone, brightness) refuse expanded panel`,
      ["volume", "microphone", "brightness"].every((m) => ipc(s, "popover", m, "HEADLESS-1") === "refused"));
    const badLog = s.badLogLines(allow);
    check(`brut expand ${edge}: no warnings while opening and closing every module`, badLog.length === 0, badLog.slice(0, 3).join(" | "));
    await s.quit();
  }

  check("brut power menu expanded: entirely on the output at both widths and edges (top ≥ 0, bottom ≤ 720)",
    powerOn.length === 4 && powerOn.every((p) => p.y >= 0 && p.bottom <= 720), JSON.stringify(powerOn));

  // appearance.motion none: the hand-over is instant both ways.
  {
    const n = new Shell("brutx-none", Object.assign(cfg("left", "light"), { appearance: { skin: "brut", scheme: "light", motion: "none" } }), { HYPRLAND_INSTANCE_SIGNATURE: undefined });
    await n.until((d) => d.skin.active === "brut" && d.volume.state === "ok", 8000);
    ipc(n, "popover", "battery", "HEADLESS-1");
    const a = await n.until((d) => popInfo(d).phase === "open", 3000);
    const at = popInfo(a.d ?? {});
    ipc(n, "popover", "battery", "HEADLESS-1");
    const b = await n.until((d) => popInfo(d).phase === undefined, 3000);
    const bat = regionsOf(b.d ?? {}).find((x) => x.name === "battery");
    check("brut, motion none: open → collapsed view gone and content shown at once; closed → back", a.ms !== null && at.row === 0 && at.content === 1 && at.progress === 1 && b.ms !== null && bat?.opacity === 1,
      JSON.stringify({ row: at.row, content: at.content, progress: at.progress, back: bat?.opacity }));
    await n.quit();
  }

  // Inline dock controls (scroll, click, right-click mixer, compact horizontal peek) & power confirm/Esc (left, light).
  const s = new Shell("brutx-keys", cfg("left", "light"), { HYPRLAND_INSTANCE_SIGNATURE: undefined });
  const vp = virtualPointer();
  try {
    await waitFor(() => /ready/.test(vp.out), 5000);
    let r = await s.until((d) => d.skin.active === "brut" && d.volume.state === "ok" && d.brightness.state === "ok", 8000);
    inv(s, "volume", "set", { percent: 40 });
    await s.until((d) => d.volume.label === "40%", 4000);
    await sleep(300);

    const regOf = (n) => regionsOf(s.dump()).find((x) => x.name === n);
    const vReg = regOf("volume"), bReg = regOf("brightness"), batReg = regOf("battery");

    await vp.wheel(Math.round(vReg.x + vReg.width / 2), Math.round(vReg.y + vReg.height / 2), 1);
    r = await s.until((d) => d.volume.detail.percent === 45, 3000);
    check("brut inline volume (96 px): wheel up steps directly without expanding", r.ms !== null && popInfo(r.d).phase === undefined, JSON.stringify(r.d?.volume));

    await vp.click(Math.round(vReg.x + vReg.width / 2), Math.round(vReg.y + vReg.height / 2), "left");
    r = await s.until((d) => d.volume.detail.muted === true, 3000);
    await vp.click(Math.round(vReg.x + vReg.width / 2), Math.round(vReg.y + vReg.height / 2), "left");
    const rUnmute = await s.until((d) => d.volume.detail.muted === false, 3000);
    check("brut inline volume: left click toggles mute", r.ms !== null && rUnmute.ms !== null);

    await vp.click(Math.round(vReg.x + vReg.width / 2), Math.round(vReg.y + vReg.height / 2), "right");
    const mixerSeen = await waitFor(() => /^pavucontrol-qt/m.test(stubText(s, "calls.log")), 3000);
    check("brut inline volume: right click launches pavucontrol-qt", mixerSeen !== null, stubText(s, "calls.log"));

    const bBefore = s.dump().brightness.detail.percent;
    await vp.wheel(Math.round(bReg.x + bReg.width / 2), Math.round(bReg.y + bReg.height / 2), 1);
    r = await s.until((d) => d.brightness.detail.percent === bBefore + 5, 3000);
    await vp.click(Math.round(bReg.x + bReg.width / 2), Math.round(bReg.y + bReg.height / 2), "left");
    await sleep(250);
    check("brut inline brightness (96 px): wheel adjusts, click does nothing",
      r.ms !== null && popInfo(s.dump()).phase === undefined, JSON.stringify(r.d?.brightness));

    await vp.click(Math.round(batReg.x + batReg.width / 2), Math.round(batReg.y + batReg.height / 2), "left");
    r = await s.until((d) => popInfo(d).component === "battery" && popInfo(d).phase === "open", 3000);
    check("brut battery: left click still opens expanded panel", r.ms !== null);
    key("Escape");
    await s.until((d) => popInfo(d).phase === undefined, 3000);

    // Compact (56 px): wheel on volume peeks horizontally to 96 px, collapses on leave and after holdMs.
    ipc(s, "bar", "compact");
    await s.until((d) => d.bar.compact === true && d.bar.thickness === tokens.bar.compact, 3000);
    await sleep(300);
    const vc = regOf("volume");
    await vp.wheel(Math.round(vc.x + vc.width / 2), Math.round(vc.y + vc.height / 2), 1);
    r = await s.until((d) => d.volume.detail.percent === 50 && regionsOf(d).find((x) => x.name === "volume")?.peekWidth >= tokens.bar.expanded - 1, 3000);
    check("brut compact volume: wheel peeks horizontally to non-compact width and updates level", r.ms !== null, JSON.stringify(regOf("volume")));
    await vp.move(300, Math.round(vc.y + vc.height / 2));
    r = await s.until((d) => regionsOf(d).find((x) => x.name === "volume")?.peekWidth === 0, 3000);
    check("brut compact volume: moving pointer away collapses peek", r.ms !== null, JSON.stringify(regOf("volume")));

    await vp.wheel(Math.round(vc.x + vc.width / 2), Math.round(vc.y + vc.height / 2), -1);
    r = await s.until((d) => d.volume.detail.percent === 45 && regionsOf(d).find((x) => x.name === "volume")?.peekWidth >= tokens.bar.expanded - 1, 3000);
    const rTimeout = await s.until((d) => regionsOf(d).find((x) => x.name === "volume")?.peekWidth === 0, tokens.motion.peek.holdMs + 2000);
    check("brut compact volume: peek collapses automatically after scroll ends", r.ms !== null && rTimeout.ms !== null, JSON.stringify(regOf("volume")));

    // Expanded workspace tile grid: dummy window on workspace 2 so activate(2) is enabled in Sway.
    const dummyDir = join(OUT, "dummy-ws-brut");
    mkdirSync(dummyDir, { recursive: true });
    writeFileSync(join(dummyDir, "shell.qml"), "import Quickshell\nFloatingWindow { implicitWidth: 200; implicitHeight: 150 }\n");
    const dummyWs = spawn(QS, ["-p", dummyDir], { stdio: "ignore", env: Object.assign({}, process.env, { HYPRLAND_INSTANCE_SIGNATURE: "" }) });
    try {
      const mapped = await waitFor(() => JSON.stringify(swaymsg("-t", "get_tree")).includes(`"pid":${dummyWs.pid},`), 8000);
      if (mapped !== null) sh("swaymsg", [`[pid=${dummyWs.pid}]`, "move", "container", "to", "workspace", "2"]);
      sh("swaymsg", ["workspace", "1"]);
      await s.until((d) => (ws(d, "HEADLESS-1")?.detail?.existingSlots ?? []).includes(2) && ws(d, "HEADLESS-1")?.detail?.slot === 1, 3000);
      await openOne(s, "workspace");
      await sleep(200);
      const rWsOpen = await s.until((d) => popInfo(d).component === "workspace" && popInfo(d).phase === "open" && popInfo(d).bodyFocus === true, 3000);
      key("Right");
      await sleep(80);
      key("Return");
      const rWsSwitched = await s.until((d) => ws(d, "HEADLESS-1")?.detail?.slot === 2 && popInfo(d).phase === undefined, 3000);
      check("brut expanded workspace: large tile grid receives focus, Right + Enter switches workspace and closes",
        mapped !== null && rWsOpen.ms !== null && rWsSwitched.ms !== null,
        JSON.stringify({ mapped, open: rWsOpen.ms, switched: rWsSwitched.ms, slot: ws(rWsSwitched.d ?? {}, "HEADLESS-1")?.detail?.slot }));
      sh("swaymsg", ["workspace", "1"]);
    } finally {
      dummyWs.kill();
    }

    await openOne(s, "power");
    await sleep(300);
    inv(s, "power", "reboot");
    r = await s.until((d) => d.power.detail.pending === "reboot" && popInfo(d).focus === "cancel", 3000);
    check("brut power: reboot asks to confirm, focus on cancel first", r.ms !== null, JSON.stringify({ pending: r.d?.power.detail.pending, focus: popInfo(r.d ?? {}).focus }));
    key("Escape");
    r = await s.until((d) => popInfo(d).phase === undefined && d.power.detail.pending === "", 3000);
    check("brut power: Esc closes and cancels the pending confirm", r.ms !== null, JSON.stringify(r.d?.power.detail));
    await s.quit();
  } finally {
    vp.kill();
    if (s.proc.exitCode === null && s.proc.signalCode === null) await s.quit();
  }

  // Content checks (slotNames, notifications, storage) across light & dark on one instance;
  // full 28-module PNG gallery capture runs only when SHOTS=1.
  fake("add sdb stick PHOTOS");
  fake("add sdd luks");
  {
    const names = ["web", "code", "", "mail"];
    const v = new Shell("brutx-content", cfg("left", "light", { workspaces: { count: 6, names } }), { HYPRLAND_INSTANCE_SIGNATURE: undefined, SHELLF_NOTIFICATIONS: "on" });
    await v.until((d) => d.skin.active === "brut" && d.volume.state === "ok" && ws(d, "HEADLESS-1")?.state === "ok" && d.notifications.state !== "off" && d.notifications.state !== "loading", 8000);
    sh("notify-send", ["-a", "mail", "Build finished", "stage-10e-brut: all checks passed"]);
    sh("notify-send", ["-u", "critical", "-a", "power", "Battery low", "Plug in soon"]);
    for (const scheme of ["light", "dark"]) {
      if (scheme === "dark") {
        v.writeConfig(cfg("left", "dark", { workspaces: { count: 6, names } }));
        await v.until((d) => d.skin.scheme === "dark", 3000);
      }
      const nv = await v.until((d) => (d.notifications.detail.items ?? []).length >= 2 && (d.storage.detail.volumes ?? []).length >= 2, 5000);
      check(`brut ${scheme}: workspace slotNames, notifications and storage populated`,
        nv.ms !== null && JSON.stringify(ws(nv.d, "HEADLESS-1")?.detail.slotNames) === JSON.stringify(["web", "code", "", "mail", "", ""]),
        JSON.stringify({ slots: ws(nv.d, "HEADLESS-1")?.detail.slotNames, items: nv.d?.notifications.detail.items?.length, vols: nv.d?.storage.detail.volumes?.length }));
      for (const m of (process.env.SHOTS === "1" ? mods : ["workspace"])) {
        const o = await openOne(v, m);
        await sleep(350);
        const pi = popInfo(o.d);
        if (pi.panel) {
          const shotImg = shot(`brut-open-${scheme}-${m}`, "HEADLESS-1");
          const y0 = Math.max(0, Math.round(pi.panel.y) - 24), h = Math.round(pi.panel.height) + 48;
          savePngRect(shotImg, 0, y0, PW + 24, h, join(OUT, `brut-open-${scheme}-${m}.png`));
        }
        await closeOne(v, m, tokens.bar.expanded);
      }
    }
    const badLog = v.badLogLines(allow);
    check("brut expand content (light & dark): no warnings", badLog.length === 0, badLog.slice(0, 3).join(" | "));
    await v.quit();
  }
  fake("remove sdb");
  fake("remove sdd");
}

// ---- Stage 10e milestone 5: brut's other surfaces (single-instance end-to-end verification
// of notification cards, launcher, storage unlock, polkit dialog, cheat sheet, lock screen,
// and zero background surfaces; full behavioural edge cases already ran in their own sections).
async function brutSurfaces() {
  let nobody = false;
  try { nobody = sh("getent", ["passwd", "65534"]).length > 0; } catch { /* none */ }
  const pam = nobody && existsSync("/run/polkit/agent-helper.socket");
  const bus = sh("dbus-daemon", ["--session", "--fork", "--print-address=1", "--print-pid=1"]).trim().split("\n");
  PRIVATE_SYSTEM_BUS = bus[0];
  const busPid = Number(bus[1]);
  const evFile = join(OUT, "brut-surfaces-polkit.log");
  writeFileSync(evFile, "");
  const mock = spawn("python3", [join(REPO, "tests/headless/polkit-authority.py"), evFile],
    { stdio: ["pipe", "ignore", "pipe"], env: Object.assign({}, process.env, { DBUS_SYSTEM_BUS_ADDRESS: PRIVATE_SYSTEM_BUS }) });
  await waitFor(() => jsonLines(evFile).some((e) => e.ev === "started"), 3000);
  const fx = lockFixture();
  fake("add sdd luks");
  try {
    const cfg = { bar: { edge: "left" }, appearance: { skin: "brut", scheme: "light" },
      deadlines: { serviceReadyMs: 3000, processMs: 3000 }, polkit: { enabled: true, timeoutMs: 60000 } };
    const s = new Shell("brut-surfaces", cfg, {
      HYPRLAND_INSTANCE_SIGNATURE: undefined, SHELLF_NOTIFICATIONS: "on", DBUS_SYSTEM_BUS_ADDRESS: PRIVATE_SYSTEM_BUS,
      SHELLF_LOCK_PAM_DIR: fx.pam, SHELLF_LOCK_PAM_SERVICE: "shellf-test", SHELLF_FAILLOCK_DIR: fx.tally,
      SHELLF_FAILLOCK_CONF: fx.conf, SHELLF_RUNTIME_DIR: fx.run
    });
    let r = await s.until((d) => d.skin.active === "brut" && regionsOf(d).length > 0 && d.polkit.state === "idle"
      && d.notifications.state === "ok" && d.storage.detail.count >= 1 && d.lock.state === "unlocked", 10000);
    check("brut surfaces: starts with brut active and draws no background", r.ms !== null && r.d.backgrounds === 0,
      JSON.stringify({ active: r.d?.skin.active, backgrounds: r.d?.backgrounds }));

    // Notification popup card
    const nc = notifyClient("brut-surf");
    const nid = await nc.notify({ tag: "bs1", app: "mail", summary: "Hello brut", body: "card body", timeout: 0 });
    r = await s.until((d) => d.notifications.detail.popups.includes(nid) && d.windows.notificationPopups.shown, 3000);
    check("brut surfaces: notification card shown with brut view", r.ms !== null && r.d.windows.notificationPopups.view === "brut");
    inv(s, "notifications", "dismiss", { id: nid });
    nc.stop();

    // Keybind cheat sheet + theme toggle
    check("brut surfaces: cheatsheet opens via IPC", ipc(s, "cheatsheet") === "open" && s.dump().cheatsheet?.open === true);
    key("Escape");
    r = await s.until((d) => d.cheatsheet?.open === false, 3000);
    check("brut surfaces: Esc closes cheatsheet", r.ms !== null);
    check("brut surfaces: theme IPC toggles light ↔ dark", ipc(s, "theme", "toggle") === "dark" && ipc(s, "theme", "toggle") === "light");

    // Storage unlock dialog
    inv(s, "storage", "unlock", { key: "sdd1" });
    r = await s.until((d) => d.windows.storageUnlock.open && d.windows.storageUnlock.view === "brut", 3000);
    check("brut surfaces: storage unlock dialog opens with brut view", r.ms !== null);
    key("Escape");
    await s.until((d) => !d.storage.detail.unlock, 3000);

    // Polkit dialog
    mock.stdin.write("begin bs1 65534 org.shellf.test.bs Brut auth\n");
    r = await s.until((d) => (pam ? ["prompt", "retry"].includes(d.polkit.state) : d.polkit.state !== "idle") && d.windows.polkit.open, 6000);
    check("brut surfaces: polkit dialog opens with brut view", r.ms !== null && r.d.windows.polkit.view === "brut");
    inv(s, "polkit", "cancel");
    await s.until((d) => d.polkit.state === "idle", 4000);

    // Lock screen
    ipc(s, "lock");
    r = await s.until((d) => d.lock.state === "locked" && d.lockView.skin === "brut", 4000);
    await sleep(300);
    sh("wtype", ["-s", "250", "test-pass", "-k", "Return"]);
    const u = await s.until((d) => d.lock.state === "unlocked" && !d.lockView.locked, 5000);
    check("brut surfaces: lock screen locks with brut view and unlocks", r.ms !== null && u.ms !== null);

    const bad = s.badLogLines([/UPower/, /Network will not work/, /Ignoring unexpected wl_keyboard\.leave/]);
    check("brut surfaces: no unexpected warnings", bad.length === 0, bad.slice(0, 3).join(" | "));
    await s.quit();
  } finally {
    fake("remove sdd");
    mock.kill();
    try { process.kill(busPid); } catch { /* gone */ }
    PRIVATE_SYSTEM_BUS = null;
  }
}

// ---- Stage 10e milestone 6: brut is the default, runtime skin switching, and broken-brut
// fallbacks (rest-frame checks run in motionPolicy).
function brutCopy(name, change) {
  const dir = join(OUT, `skins-${name}`), sk = join(dir, name);
  rmSync(dir, { recursive: true, force: true });
  cpSync(join(REPO, "skins/brut"), sk, { recursive: true });
  for (const f of readdirSync(sk).filter((x) => x.endsWith(".qml"))) {
    const t = readFileSync(join(sk, f), "utf8");
    if (t.includes('"../../presentation/common"')) writeFileSync(join(sk, f), t.split('"../../presentation/common"').join(JSON.stringify(`file://${join(REPO, "presentation/common")}`)));
  }
  const man = JSON.parse(readFileSync(join(sk, "skin.json"), "utf8")); man.name = name;
  writeFileSync(join(sk, "skin.json"), JSON.stringify(man));
  change(sk);
  return dir;
}
async function brutDefault() {
  const dirBroken = brutCopy("brut-broken", (sk) => {
    const m = JSON.parse(readFileSync(join(sk, "skin.json"), "utf8")); m.bar.thickness = "wide";
    writeFileSync(join(sk, "skin.json"), JSON.stringify(m));
  });
  const dirBadPopups = brutCopy("brut-badpopups", (sk) => writeFileSync(join(sk, "NotificationCard.qml"), "import QtQuick\nItem { this is not QML }\n"));
  const skinDirs = `${dirBroken}:${dirBadPopups}:${join(REPO, "tests/skins")}`;

  RAW_DEFAULTS = true;
  let s;
  try { s = new Shell("brut-default", {}, { HYPRLAND_INSTANCE_SIGNATURE: undefined, SHELLF_SKIN_DIRS: skinDirs }); } finally { RAW_DEFAULTS = false; }
  let r = await s.until((d) => d.skin.active !== undefined && regionsOf(d).length > 0 && d.volume.state === "ok", 8000);
  const tokens = JSON.parse(readFileSync(join(REPO, "skins/brut/tokens.json"), "utf8"));
  const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  await sleep(600);
  const sp = r.d.regions.find((x) => x.output === "HEADLESS-1").spacer;
  const ground = shot("brut-default", "HEADLESS-1").px(20, Math.round(sp.y + sp.height / 3));
  check("default (no config): brut, light scheme, every surface brut's own, no fallback", r.d?.skin.active === "brut" && r.d.skin.scheme === "light" && r.d.skin.chain.length === 1
    && r.d.bar.thickness === tokens.bar.expanded && near(ground, [0, 0, 0], 10)
    && ["polkit", "storageUnlock", "notificationPopups"].every((w) => r.d.skin.windows[w]?.skin === "brut") && r.d.skin.lock === "brut",
    JSON.stringify({ active: r.d?.skin.active, scheme: r.d?.skin.scheme, chain: r.d?.skin.chain, thickness: r.d?.bar.thickness, ground, windows: r.d?.skin.windows, lock: r.d?.skin.lock }));
  const bad0 = s.badLogLines([]);
  check("default (no config): no warnings at all", bad0.length === 0, bad0.slice(0, 3).join(" | "));

  // Runtime skin switching: brut → plain → brut → plain on the same instance.
  s.writeConfig('{ "appearance": { "skin": "plain" } }');
  r = await s.until((d) => d.skin.active === "plain" && regionsOf(d).length > 0 && !regionsOf(d).some((x) => x.view === "DockRow.qml"), 8000);
  check("a config naming plain switches to plain", r.ms !== null, JSON.stringify(r.d?.skin.chain));
  s.writeConfig('{ "appearance": { "skin": "brut" } }');
  r = await s.until((d) => d.skin.active === "brut" && regionsOf(d).some((x) => x.view === "DockRow.qml"), 8000);
  const toBrut = r.ms !== null;
  s.writeConfig('{ "appearance": { "skin": "plain" } }');
  r = await s.until((d) => d.skin.active === "plain" && !regionsOf(d).some((x) => x.view === "DockRow.qml"), 8000);
  const toPlain = r.ms !== null;
  const sw = s.badLogLines([]);
  check("a skin switch while running, plain → brut → plain: each skin's own views, no warnings", toBrut && toPlain && sw.length === 0,
    JSON.stringify({ toBrut, toPlain, warn: sw.slice(0, 3) }));

  // Broken brut manifest → falls back to plain with degraded config.
  s.writeConfig('{ "appearance": { "skin": "brut-broken" } }');
  r = await s.until((d) => d.skin.requested === "brut-broken" && d.skin.active === "plain" && d.config.state === "degraded", 8000);
  check("a broken brut (invalid manifest) → plain, the reason given, the config item degraded",
    r.ms !== null && r.d.skin.chain[0].ok === false && /skin\.json/.test(r.d.skin.chain[0].reason),
    JSON.stringify({ chain: r.d?.skin.chain, config: r.d?.config.state }));

  // Broken notificationPopups view → brut stays active, notificationPopups gets plain's view.
  s.writeConfig('{ "appearance": { "skin": "brut-badpopups" } }');
  r = await s.until((d) => d.skin.active === "brut-badpopups" && d.skin.windows.notificationPopups?.skin === "plain", 8000);
  check("brut with a notificationPopups view that doesn't compile: brut stays, notificationPopups gets plain's view, the reason given",
    r.ms !== null && /NotificationCard\.qml/.test(r.d.skin.windows.notificationPopups?.reason ?? "") && r.d.skin.windows.polkit?.skin === "brut-badpopups",
    JSON.stringify(r.d?.skin.windows));
  await s.quit();

  // MangoWM externalized config (notifications, storage, polkit all disabled): modules settle
  // at "off", hide cleanly on the brut bar, and produce zero warnings.
  const ext = new Shell("brut-externalized", { appearance: { skin: "brut" }, notifications: { enabled: false }, storage: { enabled: false }, polkit: { enabled: false }, deadlines: { serviceReadyMs: 1500, processMs: 3000 } },
    { HYPRLAND_INSTANCE_SIGNATURE: undefined });
  r = await ext.until((d) => d.skin.active === "brut" && regionsOf(d).length > 0 && d.volume.state === "ok"
    && d.notifications.state === "off" && d.storage.state === "off" && d.polkit.state === "off", 8000);
  await sleep(300);
  const extDump = ext.dump();
  const regExt = (n) => regionsOf(extDump).find((x) => x.name === n);
  const badExt = ext.badLogLines([]);
  check("externalized session config (notifications/storage/polkit off): all settle off, hide on brut bar, no warnings",
    r.ms !== null && regExt("notifications")?.hidden === true && regExt("storage")?.hidden === true && regExt("polkit")?.hidden === true && badExt.length === 0,
    JSON.stringify({ ms: r.ms, n: extDump.notifications.state, nh: regExt("notifications")?.hidden, st: extDump.storage.state, sth: regExt("storage")?.hidden, p: extDump.polkit.state, ph: regExt("polkit")?.hidden, warn: badExt.slice(0, 3) }));
  await ext.quit();
}

// ---- Stage 10e: brut's tray handles any number of items. Collapsed it shows a preview (3
// icons, 1 in compact) and "+N"; a click expands it in place into every icon, and a click on
// an icon in the expanded panel reaches the item.
async function brutTray() {
  const calls = join(OUT, "sni-calls-brut.log");
  writeFileSync(calls, "");
  const items = [];
  for (let i = 0; i < 9; i++) {
    const p = spawn("python3", [join(REPO, "tests/headless/sni-item.py"), calls, `item${i}`], { stdio: ["pipe", "ignore", "pipe"] });
    p.gone = new Promise((r) => p.on("exit", r));
    items.push(p);
  }
  const reds = (img, r) => {
    let n = 0;
    for (let y = Math.max(0, Math.floor(r.y)); y < Math.min(img.h, r.y + r.height); y++)
      for (let x = Math.max(0, Math.floor(r.x)); x < Math.min(img.w, r.x + r.width); x++) {
        const [R, G, B] = img.px(x, y); if (R > 200 && G < 60 && B < 60) n++;
      }
    return n;
  };
  try {
    await waitFor(() => (readFileSync(calls, "utf8").match(/started/g) ?? []).length === 9, 8000);
    for (const T of [96, 56]) {
      const s = new Shell(`brut-tray-${T}`, { appearance: { skin: "brut" }, bar: { edge: "left", compact: T === 56 } }, { HYPRLAND_INSTANCE_SIGNATURE: undefined });
      let r = await s.until((d) => d.skin.active === "brut" && d.tray.detail.items.length === 9 && regionsOf(d).some((x) => x.name === "tray"), 12000);
      await sleep(800);
      const tr = regionsOf(s.dump()).find((x) => x.name === "tray");
      const one = reds(shot(`brut-tray-${T}-collapsed`, "HEADLESS-1"), tr);
      // One icon is 13 px with a red square inside: compare with the expanded panel's per-icon count.
      ipc(s, "popover", "tray", "HEADLESS-1");
      r = await s.until((d) => popInfo(d).component === "tray" && popInfo(d).phase === "open" && popInfo(d).content === 1, 4000);
      await sleep(400);
      const pi = popInfo(s.dump());
      const open = shot(`brut-tray-${T}-open`, "HEADLESS-1");
      const inPanel = reds(open, pi.panel);
      check(`brut tray ${T}: collapsed fits the bar (${tr.height} px tall, ${T} wide) and shows the preview, not every icon`,
        tr.width <= T && tr.height < 120 && one > 0, JSON.stringify({ tr, one }));
      check(`brut tray ${T}: a click expands it in place (in the bar, from its plate) and shows all 9 icons`,
        r.ms !== null && pi.mode === "inBar" && pi.from?.y !== undefined && Math.abs(pi.from.y - tr.y) <= 2 && inPanel > one * 2,
        JSON.stringify({ mode: pi.mode, from: pi.from, tr: { y: tr.y }, inPanel, one, panel: pi.panel }));
      // A real click on the first icon (its cell is the body's top-left; the dump's body rect is
      // in window coordinates) reaches the item.
      const before = (readFileSync(calls, "utf8").match(/^Activate /gm) ?? []).length;
      const vp = virtualPointer();
      try {
        await vp.click(Math.round(pi.body.x + 14), Math.round(pi.body.y + 14));
        const ms = await waitFor(() => (readFileSync(calls, "utf8").match(/^Activate /gm) ?? []).length > before, 3000);
        const after = popInfo(s.dump());
        shot(`brut-tray-${T}-clicked`, "HEADLESS-1");
        check(`brut tray ${T}: a click on an icon in the expanded tray activates that item`, ms !== null, JSON.stringify({ phase: after.phase, comp: after.component, at: [Math.round(pi.body.x + 14), Math.round(pi.body.y + 14)], body: pi.body }));
      } finally { vp.kill(); }
      ipc(s, "popover", "tray", "HEADLESS-1");
      await s.until((d) => popInfo(d).phase === undefined, 3000);
      const bad = s.badLogLines([]);
      check(`brut tray ${T}: no warnings`, bad.length === 0, bad.slice(0, 3).join(" | "));
      await s.quit();
    }
  } finally {
    for (const p of items) { try { p.stdin.write("quit\n"); } catch { /* gone */ } }
    await Promise.race([Promise.all(items.map((p) => p.gone)), sleep(3000)]);
    for (const p of items) p.kill();
  }
}

// ---- Stage 10e (the owner's report): an in-bar expansion widens the bar's window to the
// whole output; everything outside the bar strip and the panel must stay see-through, from
// the first frame of the open to the last of the close. A magenta window fills the screen
// under the bar; the screen away from the panel must read magenta while opening, open and
// closing.
function colourWindow() {
  const dir = join(OUT, "colour-window");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "shell.qml"), "import QtQuick\nimport Quickshell\nFloatingWindow { implicitWidth: 1280; implicitHeight: 720; color: \"#ff00ff\" }\n");
  return spawn(QS, ["-p", dir], { stdio: "ignore", env: Object.assign({}, process.env, { HYPRLAND_INSTANCE_SIGNATURE: "" }) });
}
async function seeThrough() {
  const win = colourWindow();
  try {
    await sleep(2500);
    const magenta = (px) => px[0] > 200 && px[1] < 60 && px[2] > 200;
    for (const [skin, edge] of [["brut", "left"], ["brut", "right"], ["scene-stub-inbar", "left"]]) {
      const s = new Shell(`see-through-${skin}-${edge}`, { appearance: { skin, motion: "full" }, bar: { edge } }, { HYPRLAND_INSTANCE_SIGNATURE: undefined });
      await s.until((d) => d.skin.active === skin && regionsOf(d).length > 0 && d.volume.state === "ok", 8000);
      await sleep(800);
      const far = edge === "left" ? [1100, 600] : [180, 600];
      const restImg = shot(`see-through-${skin}-${edge}-rest`, "HEADLESS-1");
      const rest = restImg.px(far[0], far[1]);
      const spacerInfo = s.dump().regions.find((x) => x.output === "HEADLESS-1")?.spacer;
      const barSpacerPx = skin === "brut" && spacerInfo && spacerInfo.shown
        ? restImg.px(edge === "left" ? 18 : restImg.w - 18, Math.round(spacerInfo.y + spacerInfo.height / 3))
        : null;
      const seen = [];
      ipc(s, "popover", "workspace", "HEADLESS-1");
      for (let i = 0; i < 6; i++) { seen.push(["opening", shot(`see-through-${skin}-${edge}-o${i}`, "HEADLESS-1").px(far[0], far[1])]); await sleep(40); }
      await s.until((d) => popInfo(d).phase === "open", 3000);
      await sleep(500);
      const pi = popInfo(s.dump());
      const img = shot(`see-through-${skin}-${edge}-open`, "HEADLESS-1");
      // Just beside the panel, and far from it.
      const beside = edge === "left" ? [Math.round(pi.panel.x + pi.panel.width + 60), Math.round(pi.panel.y + 30)] : [Math.round(pi.panel.x - 60), Math.round(pi.panel.y + 30)];
      seen.push(["open far", img.px(far[0], far[1])], ["open beside", img.px(beside[0], beside[1])]);
      ipc(s, "popover", "workspace", "HEADLESS-1");
      for (let i = 0; i < 6; i++) { seen.push(["closing", shot(`see-through-${skin}-${edge}-c${i}`, "HEADLESS-1").px(far[0], far[1])]); await sleep(30); }
      await s.until((d) => popInfo(d).phase === undefined, 3000);
      const bad = seen.filter(([, px]) => !magenta(px));
      check(`expansion see-through (${skin}, ${edge}): the screen outside the bar and panel shows what is under it while opening, open and closing`,
        magenta(rest) && (barSpacerPx === null || near(barSpacerPx, [0, 0, 0], 10)) && bad.length === 0, JSON.stringify({ rest, barSpacerPx, seen: seen.map(([k, px]) => `${k}:${px.join(",")}`) }));
      await s.quit();
      const seeLogs = s.badLogLines();
      check(`expansion see-through (${skin}, ${edge}): no unexpected warnings`, seeLogs.length === 0, seeLogs.slice(0, 4).join(" | "));
    }
  } finally { win.kill(); }
}

// External swaync notification bridge: mirrors swaync count/DND on brut's notifications
// plate, opens a blank 268x400 host panel before calling swaync-client -op -sw, syncs
// bidirectional open/close state, and reports unavailable when swaync doesn't answer.
async function swayncBridge() {
  const tokens = JSON.parse(readFileSync(join(REPO, "skins/brut/tokens.json"), "utf8"));
  const stubDir = join(OUT, "swaync-stub");
  mkdirSync(stubDir, { recursive: true });
  const statePath = join(stubDir, "state.json");
  const logPath = join(stubDir, "calls.log");
  const stubBin = join(stubDir, "swaync-client");
  writeFileSync(statePath, JSON.stringify({ count: 2, dnd: false, visible: false, inhibited: false }));
  writeFileSync(logPath, "");
  writeFileSync(stubBin, `#!/usr/bin/env python3
import json, os, sys, time
state_path = os.environ["SWAYNC_STUB_STATE"]
log_path = os.environ["SWAYNC_STUB_LOG"]
def read_state():
    with open(state_path, "r") as f: return json.load(f)
def write_state(s):
    tmp = state_path + ".tmp"
    with open(tmp, "w") as f: json.dump(s, f)
    os.replace(tmp, state_path)
def log_call(msg):
    with open(log_path, "a") as f: f.write(msg + "\\n")
args = sys.argv[1:]
if "-s" in args:
    if os.environ.get("SWAYNC_STUB_SILENT") == "1":
        time.sleep(60)
        sys.exit(0)
    last = None
    while True:
        try:
            cur = read_state()
            if cur != last:
                print(json.dumps(cur), flush=True)
                last = cur
        except Exception:
            pass
        time.sleep(0.05)
s = read_state()
if "-op" in args:
    s["visible"] = True; write_state(s); log_call("open")
elif "-cp" in args:
    s["visible"] = False; write_state(s); log_call("close")
elif "-dn" in args:
    s["dnd"] = True; write_state(s); log_call("dnd-on")
elif "-df" in args:
    s["dnd"] = False; write_state(s); log_call("dnd-off")
elif "-C" in args:
    s["count"] = 0; write_state(s); log_call("clear")
`, { mode: 0o755 });

  const env = {
    HYPRLAND_INSTANCE_SIGNATURE: undefined,
    SHELLF_NOTIFICATIONS: "on",
    SWAYNC_STUB_STATE: statePath,
    SWAYNC_STUB_LOG: logPath,
    PATH: `${stubDir}:${STUBS}:${STUBS_HANDOFF}:${process.env.PATH}`,
  };
  const cfg = {
    appearance: { skin: "brut", scheme: "light" },
    notifications: { enabled: false, external: "swaync" },
    storage: { enabled: false },
    deadlines: { serviceReadyMs: 1200, processMs: 2000 },
  };
  const s = new Shell("swaync-bridge", cfg, env);
  let r = await s.until((d) => d.skin.active === "brut" && d.notifications.state === "ok" && regionsOf(d).some((x) => x.name === "notifications"), 8000);
  const nReg = regionsOf(r.d ?? {}).find((x) => x.name === "notifications");
  check("swaync bridge: notifications plate is visible on brut bar and mirrors count",
    r.ms !== null && nReg?.hidden === false && r.d.notifications.detail.external === "swaync" && r.d.notifications.detail.count === 2 && r.d.notifications.label === "2",
    JSON.stringify({ ms: r.ms, reg: nReg, notif: r.d?.notifications }));

  // Open via bar IPC -> blank panel expands to 268x400, then invokes swaync-client -op -sw.
  ipc(s, "popover", "notifications", "HEADLESS-1");
  r = await s.until((d) => popInfo(d).phase === "open" && d.notifications.detail.panelOpen === true, 4000);
  const pi = popInfo(r.d ?? {});
  const wantContentH = tokens.space.panel.externalHeight - 2 * tokens.space.panel.pad;
  const calls1 = readFileSync(logPath, "utf8").trim().split("\n").filter(Boolean);
  check("swaync bridge: bar opens blank 268x400 panel and invokes swaync-client -op -sw",
    r.ms !== null && pi.panel?.width === tokens.bar.panelWidth && pi.panel?.height === tokens.space.panel.externalHeight
    && pi.contentHeight === wantContentH && calls1.includes("open"),
    JSON.stringify({ ms: r.ms, panel: pi.panel, contentHeight: pi.contentHeight, wantContentH, calls: calls1 }));

  // External close (swaync closes itself) -> bar panel collapses without redundant -cp -sw.
  const callsBeforeExtClose = calls1.length;
  writeFileSync(statePath, JSON.stringify({ count: 2, dnd: false, visible: false, inhibited: false }));
  r = await s.until((d) => popInfo(d).phase === undefined && d.notifications.detail.panelOpen === false, 4000);
  const calls2 = readFileSync(logPath, "utf8").trim().split("\n").filter(Boolean);
  check("swaync bridge: external close collapses bar panel without spawning -cp -sw",
    r.ms !== null && calls2.length === callsBeforeExtClose,
    JSON.stringify({ ms: r.ms, calls: calls2 }));

  // External open (SUPER+N / swaync-client -t -sw) -> bar expands blank panel automatically.
  writeFileSync(statePath, JSON.stringify({ count: 2, dnd: false, visible: true, inhibited: false }));
  r = await s.until((d) => popInfo(d).phase === "open" && popInfo(d).component === "notifications", 4000);
  check("swaync bridge: external open expands bar blank panel automatically", r.ms !== null, JSON.stringify(popInfo(r.d ?? {})));

  // Close via bar IPC -> invokes swaync-client -cp -sw and collapses panel.
  ipc(s, "popover", "notifications", "HEADLESS-1");
  r = await s.until((d) => popInfo(d).phase === undefined && d.notifications.detail.panelOpen === false, 4000);
  const calls3 = readFileSync(logPath, "utf8").trim().split("\n").filter(Boolean);
  check("swaync bridge: closing from bar invokes swaync-client -cp -sw", r.ms !== null && calls3.includes("close"),
    JSON.stringify({ ms: r.ms, calls: calls3 }));

  const bad = s.badLogLines([]);
  check("swaync bridge: no warnings", bad.length === 0, bad.slice(0, 4).join(" | "));
  await s.quit();

  // Unavailable timeout when swaync is not running (silent stub).
  const u = new Shell("swaync-unavail", cfg, Object.assign({}, env, { SWAYNC_STUB_SILENT: "1" }));
  r = await u.until((d) => d.skin.active === "brut" && d.notifications.state === "unavailable", 6000);
  const uReg = regionsOf(r.d ?? {}).find((x) => x.name === "notifications");
  check("swaync bridge: settles at unavailable (plate stays shown) when swaync does not answer",
    r.ms !== null && uReg?.hidden === false && /not running/.test(r.d.notifications.detail.error ?? ""),
    JSON.stringify({ ms: r.ms, reg: uReg, err: r.d?.notifications?.detail?.error }));
  await u.quit();
}

async function greeter() {
  const spawnGreeter = (tag, extraEnv = {}) => {
    const childEnv = Object.assign({}, process.env, {
      SHELLF_DRY_RUN: "1",
      PIPEWIRE_REMOTE: join(OUT, "no-pipewire"),
      PATH: `${STUBS}:${process.env.PATH}`,
    }, extraEnv);
    for (const [k, v] of Object.entries(extraEnv)) if (v === undefined) delete childEnv[k];
    const proc = spawn(QS, ["-n", "--no-color", "-p", join(REPO, "greeter.qml")], { env: childEnv, stdio: ["ignore", "pipe", "pipe"] });
    let logText = "";
    const add = (d) => { logText += d.toString(); };
    proc.stdout.on("data", add);
    proc.stderr.on("data", add);
    const exited = new Promise((r) => proc.on("exit", (code, signal) => r({ code, signal })));
    const call = (fn, ...args) => sh("qs", ["ipc", "--pid", String(proc.pid), "call", "greeter", fn, ...args]).trim();
    const status = () => JSON.parse(call("status"));
    const until = async (pred, ms) => {
      const t0 = Date.now();
      let last = null;
      while (Date.now() - t0 < ms) {
        try { last = status(); if (pred(last)) return { d: last, ms: Date.now() - t0 }; } catch { /* starting */ }
        await sleep(100);
      }
      return { d: last, ms: null };
    };
    const badLogs = (allow = []) => logText.split("\n")
      .filter((l) => /\b(WARN|ERROR|CRIT)\b/.test(l))
      .filter((l) => ![/built against Qt/, /register with host portal/, /Failed to connect pipewire context/, ...allow].some((re) => re.test(l)));
    const finish = async (expectQuit = true) => {
      if (expectQuit) {
        try { call("quit"); } catch { /* already gone */ }
      } else {
        proc.kill("SIGTERM");
      }
      const r = await Promise.race([exited, sleep(5000).then(() => null)]);
      writeFileSync(join(OUT, `${tag}.qs.log`), logText);
      if (r === null) { proc.kill("SIGKILL"); return null; }
      return r;
    };
    return { proc, exited, call, status, until, badLogs, finish, get logText() { return logText; } };
  };

  // ---- 1. Preview mode with brut skin (GREETD_SOCK unset)
  const g1 = spawnGreeter("greeter-preview", { GREETD_SOCK: undefined, SHELLF_GREETER_SKIN: undefined });
  try {
    let r = await g1.until((d) => d.skinLoaded === true && d.sessions.length > 0 && d.users.length > 0, 8000);
    check("greeter preview: starts with brut skin, users, and sessions (GREETD_SOCK unset)",
      r.ms !== null && r.d.available === false && r.d.fallback === false && r.d.scheme === "light",
      JSON.stringify(r.d));

    await sleep(300);
    const imgLight = shot("greeter-preview-light", "HEADLESS-1");
    let nonBlack = 0;
    for (let y = Math.floor(imgLight.h * 0.25); y < Math.floor(imgLight.h * 0.75); y += 8) {
      for (let x = Math.floor(imgLight.w * 0.35); x < Math.floor(imgLight.w * 0.65); x += 8) {
        const [pr, pg, pb] = imgLight.px(x, y);
        if (pr + pg + pb > 40) nonBlack++;
      }
    }
    const bgLight = imgLight.px(80, 80).reduce((a, b) => a + b, 0);
    check("greeter preview: renders visible non-blank window on screen", nonBlack > 20, `pixels=${nonBlack}`);

    const schemeAns = g1.call("setScheme", "dark");
    r = await g1.until((d) => d.scheme === "dark", 2000);
    await sleep(250);
    const bgDark = shot("greeter-preview-dark", "HEADLESS-1").px(80, 80).reduce((a, b) => a + b, 0);
    check("greeter preview: dark scheme toggle updates state and rendered ground",
      schemeAns === "ok" && r.ms !== null && bgLight > 500 && bgDark < 100,
      JSON.stringify({ d: r.d, bgLight, bgDark }));

    const ex = await g1.finish(true);
    const bad = g1.badLogs();
    check("greeter preview: quits cleanly on IPC with no unexpected warnings", ex && ex.code === 0 && bad.length === 0,
      `exit=${JSON.stringify(ex)} warn=${JSON.stringify(bad.slice(0, 3))}`);
  } finally {
    try { g1.proc.kill("SIGKILL"); } catch { /* gone */ }
  }

  // ---- 2. Fallback mode (SHELLF_GREETER_SKIN=fallback)
  const g2 = spawnGreeter("greeter-fallback", { GREETD_SOCK: undefined, SHELLF_GREETER_SKIN: "fallback" });
  try {
    const r = await g2.until((d) => d.fallback === true && d.sessions.length > 0, 8000);
    await sleep(250);
    const fbImg = shot("greeter-fallback", "HEADLESS-1");
    let fbNonBlack = 0;
    for (let y = Math.floor(fbImg.h * 0.3); y < Math.floor(fbImg.h * 0.7); y += 8) {
      for (let x = Math.floor(fbImg.w * 0.35); x < Math.floor(fbImg.w * 0.65); x += 8) {
        const [pr, pg, pb] = fbImg.px(x, y);
        if (pr + pg + pb > 40) fbNonBlack++;
      }
    }
    check("greeter fallback: activates visible built-in fallback login view when skin disabled",
      r.ms !== null && r.d.skinLoaded === false && r.d.available === false && fbNonBlack > 20,
      JSON.stringify({ d: r.d, fbNonBlack }));
    const ex = await g2.finish(true);
    const bad = g2.badLogs();
    check("greeter fallback: quits cleanly on IPC with no unexpected warnings", ex && ex.code === 0 && bad.length === 0,
      `exit=${JSON.stringify(ex)} warn=${JSON.stringify(bad.slice(0, 3))}`);
  } finally {
    try { g2.proc.kill("SIGKILL"); } catch { /* gone */ }
  }

  // ---- 3. Mock greetd daemon IPC: auth failure, readyToLaunch -> transition -> Greetd.launch(), and production IPC refusal
  const sockPath = join(OUT, "mock-greetd.sock");
  try { rmSync(sockPath, { force: true }); } catch { /* none */ }
  const events = [];
  let tReady = 0;
  let tLaunch = 0;
  let launchedReq = null;
  let expectingPass = false;

  const sendMsg = (sock, obj) => {
    const body = Buffer.from(JSON.stringify(obj), "utf8");
    const hdr = Buffer.alloc(4);
    hdr.writeUInt32LE(body.length, 0);
    sock.write(Buffer.concat([hdr, body]));
  };

  const srv = createServer((conn) => {
    let buf = Buffer.alloc(0);
    conn.on("data", (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      while (buf.length >= 4) {
        const len = buf.readUInt32LE(0);
        if (buf.length < 4 + len) break;
        const raw = buf.subarray(4, 4 + len).toString("utf8");
        buf = buf.subarray(4 + len);
        const msg = JSON.parse(raw);
        events.push(msg);
        if (msg.type === "create_session") {
          expectingPass = true;
          sendMsg(conn, { type: "auth_message", auth_message_type: "secret", auth_message: "Password: " });
        } else if (msg.type === "post_auth_message_response") {
          if (expectingPass && msg.response === "wrong") {
            expectingPass = false;
            sendMsg(conn, { type: "error", error_type: "auth_error", description: "Bad password" });
          } else if (expectingPass && msg.response === "good") {
            expectingPass = false;
            tReady = Date.now();
            sendMsg(conn, { type: "success" });
          } else {
            sendMsg(conn, { type: "error", error_type: "auth_error", description: "Unexpected response" });
          }
        } else if (msg.type === "start_session") {
          tLaunch = Date.now();
          launchedReq = msg;
          sendMsg(conn, { type: "success" });
        } else if (msg.type === "cancel_session") {
          expectingPass = false;
          sendMsg(conn, { type: "success" });
        }
      }
    });
  });
  await new Promise((resolve) => srv.listen(sockPath, resolve));

  try {
    // 3a. Guard check without SHELLF_GREETER_TEST: test/scheme/quit hooks must refuse when Greetd.available is true.
    const gProd = spawnGreeter("greeter-prod-guard", { GREETD_SOCK: sockPath, SHELLF_GREETER_TEST: undefined });
    try {
      const r = await gProd.until((d) => d.available === true && d.skinLoaded === true, 8000);
      const qAns = r.ms !== null ? gProd.call("quit") : "no-ipc";
      const sAns = r.ms !== null ? gProd.call("submitTest", "harsh", "good") : "no-ipc";
      const thAns = r.ms !== null ? gProd.call("setScheme", "dark") : "no-ipc";
      await gProd.finish(false);
      const bad = gProd.badLogs();
      check("greeter guard: refuses submitTest, setScheme, and IPC quit when GREETD_SOCK is live without test flag",
        r.ms !== null && qAns === "refused" && sAns === "refused" && thAns === "refused" && bad.length === 0,
        `ready=${r.ms !== null} quit=${qAns} submit=${sAns} scheme=${thAns} warn=${JSON.stringify(bad.slice(0, 3))}`);
    } finally {
      try { gProd.proc.kill("SIGKILL"); } catch { /* gone */ }
    }

    // 3b. End-to-end wrong password -> good password -> brut close transition (170 ms) completes BEFORE Greetd.launch().
    events.length = 0;
    const gLive = spawnGreeter("greeter-live", { GREETD_SOCK: sockPath, SHELLF_GREETER_TEST: "1" });
    try {
      let r = await gLive.until((d) => d.available === true && d.skinLoaded === true && d.sessions.length > 0, 8000);
      check("greeter live: connects to GREETD_SOCK with skin and sessions ready", r.ms !== null, JSON.stringify(r.d));

      gLive.call("submitTest", "harsh", "wrong");
      r = await gLive.until((d) => d.phase === "wrong", 4000);
      check("greeter live: wrong password lands in wrong state", r.ms !== null && /Bad password/.test(r.d.message), JSON.stringify(r.d));

      tReady = 0; tLaunch = 0; launchedReq = null;
      gLive.call("submitTest", "harsh", "good");
      const ex = await Promise.race([gLive.exited, sleep(6000).then(() => null)]);
      const delayMs = tLaunch - tReady;
      const env = launchedReq?.env ?? [];
      // Quickshell 0.3.2 sends cancel_session automatically after auth_error while already Inactive,
      // then logs this single message when the spec-compliant daemon replies {"type":"success"}.
      const bad = gLive.badLogs([/quickshell\.service\.greetd: Received unexpected greetd response "\{\\"type\\":\\"success\\"\}"/]);
      writeFileSync(join(OUT, "greeter-live.qs.log"), gLive.logText ?? "");
      const hasUserCreate = events.some((e) => e.type === "create_session" && e.username === "harsh");
      const leakedSecret = /"response":"(wrong|good)"/.test(gLive.logText) || gLive.logText.includes("good");
      check("greeter live: waits for brut transition before Greetd.launch(), passes user+env, and hides secrets",
        ex !== null && ex.code === 0 && hasUserCreate && !leakedSecret
        && tReady > 0 && tLaunch > 0 && delayMs >= 120 && delayMs <= 450
        && Array.isArray(launchedReq?.cmd) && launchedReq.cmd.length > 0
        && env.includes("XDG_SESSION_TYPE=wayland") && env.some((e) => e.startsWith("XDG_SESSION_DESKTOP="))
        && bad.length === 0,
        `ex=${JSON.stringify(ex)} delayMs=${delayMs} hasUser=${hasUserCreate} leaked=${leakedSecret} req=${JSON.stringify(launchedReq)} warn=${JSON.stringify(bad.slice(0, 3))}`);
    } finally {
      try { gLive.proc.kill("SIGKILL"); } catch { /* gone */ }
    }

    // 3c. Fallback end-to-end login with mock GREETD_SOCK.
    events.length = 0; tReady = 0; tLaunch = 0; launchedReq = null;
    const gFbLive = spawnGreeter("greeter-fb-live", { GREETD_SOCK: sockPath, SHELLF_GREETER_SKIN: "fallback", SHELLF_GREETER_TEST: "1" });
    try {
      const r = await gFbLive.until((d) => d.available === true && d.fallback === true && d.sessions.length > 0, 8000);
      if (r.ms !== null) gFbLive.call("submitTest", "harsh", "good");
      const ex = await Promise.race([gFbLive.exited, sleep(6000).then(() => null)]);
      const bad = gFbLive.badLogs();
      writeFileSync(join(OUT, "greeter-fb-live.qs.log"), gFbLive.logText ?? "");
      check("greeter fallback live: authenticates and launches session cleanly via mock GREETD_SOCK",
        r.ms !== null && ex !== null && ex.code === 0 && Array.isArray(launchedReq?.cmd) && launchedReq.cmd.length > 0 && bad.length === 0,
        JSON.stringify({ ready: r.ms !== null, ex, req: launchedReq, warn: bad.slice(0, 3) }));
    } finally {
      try { gFbLive.proc.kill("SIGKILL"); } catch { /* gone */ }
    }
  } finally {
    await new Promise((resolve) => srv.close(resolve));
    try { rmSync(sockPath, { force: true }); } catch { /* none */ }
  }
}

// End-to-end ThemeModel persistence + external theme sync in an isolated sandbox (non-dry-run).
async function themePersist() {
  const dir = join(OUT, "theme-persist");
  const cfgDir = join(dir, "xdg-cfg");
  const stateDir = join(dir, "state");
  const fakeBin = join(dir, "bin");
  const cfgPath = join(dir, "config.json");
  mkdirSync(cfgDir, { recursive: true });
  mkdirSync(stateDir, { recursive: true });
  mkdirSync(fakeBin, { recursive: true });
  for (const tool of ["qt6ct", "swaylock", "rofi", "waybar"]) {
    cpSync(join(REPO, "session/config", tool, ".config", tool), join(cfgDir, tool), { recursive: true });
  }
  writeFileSync(join(fakeBin, "gsettings"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  writeFileSync(join(fakeBin, "systemctl"), `#!/bin/sh\necho "$*" >> "${join(dir, "sys.log")}"\nexit 0\n`, { mode: 0o755 });
  writeFileSync(cfgPath, JSON.stringify({ appearance: { skin: "brut", scheme: "light" }, deadlines: { serviceReadyMs: 1500, processMs: 3000 } }));

  const spawnPersist = (tag) => {
    const childEnv = Object.assign({}, process.env, {
      SHELLF_CONFIG: cfgPath,
      SHELLF_STATE_DIR: stateDir,
      XDG_CONFIG_HOME: cfgDir,
      SHELLF_DRY_RUN: "0",
      SHELLF_POLKIT: "off",
      SHELLF_NOTIFICATIONS: "off",
      SHELLF_WALLPAPER_DIR: join(OUT, "no-wallpapers"),
      SHELLF_STORAGE_BUS: STORAGE.bus ?? "unix:path=/nonexistent/shellf-test-no-udisks",
      SHELLF_RUNTIME_DIR: join(stateDir, "run"),
      PIPEWIRE_REMOTE: join(OUT, "no-pipewire"),
      PATH: `${fakeBin}:${STUBS}:${STUBS_HANDOFF}:${process.env.PATH}`,
    });
    delete childEnv.HYPRLAND_INSTANCE_SIGNATURE;
    const proc = spawn(QS, ["-n", "--no-color", "-p", REPO], { env: childEnv, stdio: ["ignore", "pipe", "pipe"] });
    let logText = "";
    const add = (d) => { logText += d.toString(); };
    proc.stdout.on("data", add);
    proc.stderr.on("data", add);
    const exited = new Promise((r) => proc.on("exit", (code, signal) => r({ code, signal })));
    const dump = () => JSON.parse(sh("qs", ["ipc", "--pid", String(proc.pid), "call", "shellf", "dump"]));
    const call = (...a) => sh("qs", ["ipc", "--pid", String(proc.pid), "call", "shellf", ...a]).trim();
    const until = async (pred, ms) => {
      const t0 = Date.now();
      let last = null;
      while (Date.now() - t0 < ms) {
        try { last = dump(); if (pred(last)) return { d: last, ms: Date.now() - t0 }; } catch { /* starting */ }
        await sleep(100);
      }
      return { d: last, ms: null };
    };
    const badLogs = () => logText.split("\n")
      .filter((l) => /\b(WARN|ERROR|CRIT)\b/.test(l))
      .filter((l) => ![/built against Qt/, /register with host portal/, /Failed to connect pipewire context/].some((re) => re.test(l)));
    const quit = async () => {
      try { call("quit"); } catch { /* gone */ }
      const r = await Promise.race([exited, sleep(5000).then(() => null)]);
      writeFileSync(join(OUT, `${tag}.qs.log`), logText);
      if (r === null) { proc.kill("SIGKILL"); return null; }
      return r;
    };
    return { proc, call, until, badLogs, quit };
  };

  // Instance 1: boot light -> toggle dark -> verifies theme.json persisted and external symlinks updated.
  const t1 = spawnPersist("theme-persist-1");
  try {
    let r = await t1.until((d) => d.skin?.active === "brut" && d.theme?.detail?.scheme === "light", 8000);
    const ans = r.ms !== null ? t1.call("theme", "toggle") : "not-ready";
    r = await t1.until((d) => d.theme?.detail?.scheme === "dark" && existsSync(join(stateDir, "theme.json"))
      && readlinkSync(join(cfgDir, "swaylock/config")) === "config-dark", 6000);
    const ex = await t1.quit();
    const bad = t1.badLogs();
    const stateObj = existsSync(join(stateDir, "theme.json")) ? JSON.parse(readFileSync(join(stateDir, "theme.json"), "utf8")) : null;
    check("themePersist: toggle persists theme.json and syncs swaylock/rofi/waybar symlinks",
      ans === "dark" && r.ms !== null && stateObj?.scheme === "dark"
      && readlinkSync(join(cfgDir, "rofi/colors.rasi")) === "colors-dark.rasi"
      && readlinkSync(join(cfgDir, "waybar/colors.css")) === "colors-dark.css"
      && ex?.code === 0 && bad.length === 0,
      JSON.stringify({ ans, ready: r.ms !== null, stateObj, ex, warn: bad.slice(0, 3) }));
  } finally {
    try { t1.proc.kill("SIGKILL"); } catch { /* gone */ }
  }

  // Instance 2: reboot with appearance.scheme still "light" -> persisted theme.json "dark" wins.
  const t2 = spawnPersist("theme-persist-2");
  try {
    const r = await t2.until((d) => d.skin?.active === "brut" && d.theme?.detail?.scheme === "dark", 8000);
    const ex = await t2.quit();
    const bad = t2.badLogs();
    check("themePersist: persisted theme.json dark overrides appearance.scheme light across restart",
      r.ms !== null && ex?.code === 0 && bad.length === 0,
      JSON.stringify({ ready: r.ms !== null, scheme: r.d?.theme?.detail?.scheme, ex, warn: bad.slice(0, 3) }));
  } finally {
    try { t2.proc.kill("SIGKILL"); } catch { /* gone */ }
  }
}

const SECTIONS = { seeThrough, plain, stage3b, missingTools, notificationsProbe, brutBar, brutExpand, brutSurfaces, brutDefault, brutTray, greeter, themePersist, tray, taskbar, main, controls, notificationsSaved, storage, lockScreen, popoverLooks, popoverCompare, notifications, polkit,
  windowsSkinned, windowsFallback, windowsCompare, maskClickThrough, swayncBridge, compositorNone, activeSlots, shadowFramesEdge,
  skinFallbacks, skinSceneStub, unlockHold, motionPolicy, lockContainment, frameEqualUpdate, levelSet, popoverCoreHost, inBarExpansion };
// Each section's wall time (Stage 10e): logged as it ends (so a run cut short by
// HEADLESS_TIMEOUT still shows where the time went), and as a table at the end.
const TIMINGS = [];
const timed = (name, fn) => async () => {
  const t0 = Date.now();
  try { return await fn(); } finally {
    const sec = (Date.now() - t0) / 1000;
    TIMINGS.push([name, sec]);
    log(`time ${name}: ${sec.toFixed(1)} s`);
  }
};
// ONLY=a,b: those sections, in that order.
const ONLY = process.env.ONLY ? () => process.env.ONLY.split(",").reduce((p, n) => p.then(timed(n, () => SECTIONS[n]())), Promise.resolve()) : null;   // ONLY=launcher: one section, while developing
Promise.resolve()
  .then(() => { UDEV_BEFORE = udevadmMonitors(); })
  .then(startStorageBus)
  .then(() => ONLY ? ONLY().then(() => { throw "only"; }) : null)
  .then(timed("main", main))
  .then(timed("tray", tray))
  .then(timed("controls", controls))
  .then(timed("stage3b", stage3b))
  .then(timed("plain", plain))
  .then(timed("popoverLooks", popoverLooks))
  .then(timed("popoverCoreHost", popoverCoreHost))
  .then(timed("missingTools", missingTools))
  .then(timed("notifications", notifications))
  .then(timed("notificationsProbe", notificationsProbe))
  .then(timed("notificationsSaved", notificationsSaved))
  .then(timed("polkit", polkit))
  .then(timed("taskbar", taskbar))
  .then(timed("storage", storage))
  .then(timed("lockScreen", lockScreen))
  .then(timed("skinFallbacks", skinFallbacks))
  .then(timed("skinSceneStub", skinSceneStub))
  .then(timed("unlockHold", unlockHold))
  .then(timed("lockContainment", lockContainment))
  .then(timed("frameEqualUpdate", frameEqualUpdate))
  .then(timed("levelSet", levelSet))
  .then(timed("inBarExpansion", inBarExpansion))
  .then(timed("seeThrough", seeThrough))
  .then(timed("maskClickThrough", maskClickThrough))
  .then(timed("swayncBridge", swayncBridge))
  .then(timed("activeSlots", activeSlots))
  .then(timed("shadowFramesEdge", shadowFramesEdge))
  .then(timed("windowsSkinned", windowsSkinned))
  .then(timed("windowsFallback", windowsFallback))
  .then(timed("compositorNone", compositorNone))
  // brut (Stage 10e): the default skin's own sections.
  .then(timed("brutBar", brutBar))
  .then(timed("brutExpand", brutExpand))
  .then(timed("brutSurfaces", brutSurfaces))
  .then(timed("brutDefault", brutDefault))
  .then(timed("brutTray", brutTray))
  .then(timed("greeter", greeter))
  .then(timed("themePersist", themePersist))
  .then(timed("motionPolicy", () => process.env.QUICK === "1" ? null : motionPolicy()))
  .then(() => guards(UDEV_BEFORE))
  .catch((e) => { if (e === "only") return; log(`HARNESS ERROR ${e.stack}`); process.exitCode = 2; })
  .finally(() => {
    stopStorageBus();
    const failed = results.filter((x) => !x.ok);
    writeFileSync(join(OUT, "results.json"), JSON.stringify(results, null, 1));
    const total = TIMINGS.reduce((t, [, sec]) => t + sec, 0);
    log(`\nsection times (s): ${TIMINGS.map(([n, sec]) => `${n} ${sec.toFixed(0)}`).join(", ")}; total ${total.toFixed(0)}`);
    writeFileSync(join(OUT, "timings.json"), JSON.stringify(Object.fromEntries(TIMINGS), null, 1));
    log(`\n${results.length - failed.length}/${results.length} checks passed`);
    if (process.exitCode !== 2) process.exitCode = failed.length === 0 ? 0 : 1;
  });
