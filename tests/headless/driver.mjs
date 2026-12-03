// Tier A driver. Runs *inside* a headless Sway (see run.sh) and drives test instances of
// the shell through `qs ipc`. It decides pass/fail itself and ends every instance with the
// shell's IPC quit(), so the three outcomes are distinct:
//   exit 0 = all checks passed, 1 = a check failed, 2 = harness error,
//   and run.sh's outer `timeout` (exit 124) = something hung.
// Env: REPO (repo root), OUT (artifact dir), QUICK=1 skips the minute-boundary clock check.
import { spawn, execFileSync } from "node:child_process";
import { writeFileSync, readFileSync, renameSync, mkdirSync, existsSync, readdirSync, symlinkSync } from "node:fs";
import { join } from "node:path";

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

function check(name, ok, msg = "") {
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
class Shell {
  constructor(tag, config, env = {}, cfgPath = null) {
    this.tag = tag;
    this.cfgPath = cfgPath ?? join(OUT, `${tag}.config.json`);
    this.logPath = join(OUT, `${tag}.qs.log`);
    this.stubDir = join(OUT, `stub-${tag}`);
    mkdirSync(this.stubDir, { recursive: true });
    if (config !== null) writeFileSync(this.cfgPath, JSON.stringify(config));
    const childEnv = Object.assign({}, process.env, {
      SHELLF_CONFIG: this.cfgPath, SHELLF_STUB_DIR: this.stubDir, PIPEWIRE_REMOTE: join(OUT, "no-pipewire"),
      PATH: `${STUBS}:${STUBS_HANDOFF}:${process.env.PATH}`,
    }, env, { SHELLF_DRY_RUN: "1" });
    for (const [k, v] of Object.entries(env)) if (v === undefined) delete childEnv[k];
    this.started = Date.now();
    this.proc = spawn(QS, ["-p", REPO], { env: childEnv, stdio: ["ignore", "pipe", "pipe"] });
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
  s.writeConfig('{ // comment\n "bar": { "edge": "left" } }');
  await sleep(300);
  r = await s.until((d) => d.config.state === "error" && /parse error/.test(d.config.detail.error), 3000);
  check("config: a // comment is a parse error (no JSONC)", r.ms !== null && r.d.edge === "right", r.d?.config.detail.error);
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

  // Clock: exactly one change across a minute boundary, within 1 s of :00.
  if (process.env.QUICK !== "1") {
    const toBoundary = 60000 - (Date.now() % 60000);
    log(`     waiting ${Math.round(toBoundary / 1000)} s for a minute boundary`);
    const changes = [];
    let prev = s.dump().clock.label;
    const end = Date.now() + toBoundary + 3000;
    while (Date.now() < end) {
      const c = s.dump().clock.label;
      if (c !== prev) { changes.push({ at: new Date(), label: c }); prev = c; }
      await sleep(100);
    }
    // ClockModel holds an early SystemClock tick until the boundary, so the change must come
    // at or after :00 and less than 0.5 s late. `late` is ms after the boundary (negative = early).
    const late = (t) => { const m = t.getTime() % 60000; return m > 30000 ? m - 60000 : m; };
    const ok = changes.length === 1 && late(changes[0].at) >= 0 && late(changes[0].at) < 500;
    check("clock: one change across the minute boundary, 0–0.5 s after :00", ok,
      changes.map((c) => `${c.label} at ${c.at.toISOString()} (${late(c.at)} ms)`).join(", ") || "no change");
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

  // ---- 4. Missing config file: defaults, config contract absent.
  const missing = new Shell("missing-config", null, { HYPRLAND_INSTANCE_SIGNATURE: undefined });
  r = await missing.until((d) => d.config.state !== "loading", 10000);
  check("config: missing file → absent, defaults", r.d?.config.state === "absent" && r.d?.edge === "left", r.d?.config.state);
  await missing.quit();

  // ---- 5. Config created while running, in an existing directory and in a new one.
  for (const [tag, dir] of [["create-config", join(OUT, "cfg-existing-dir")], ["create-config-dir", join(OUT, "cfg-new-dir", "shellf")]]) {
    // "create-config-dir": the parent exists (like ~/.config) but shellf/ doesn't yet.
    mkdirSync(tag === "create-config" ? dir : join(dir, ".."), { recursive: true });
    const c = new Shell(tag, null, { HYPRLAND_INSTANCE_SIGNATURE: undefined }, join(dir, "config.json"));
    r = await c.until((d) => d.config.state === "absent", 10000);
    check(`${tag}: starts absent`, r.ms !== null, r.d?.config.state);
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
  check("volume: pavucontrol found → openMixer enabled", v.actions.find((a) => a.id === "openMixer")?.enabled === true);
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
  check("volume: openMixer launches pavucontrol (stub)", ans === "ok" && await waitFor(() => /^pavucontrol/m.test(stubText(c, "calls.log")), 3000) !== null, ans);
  writeFileSync(join(c.stubDir, "wpctl.fail"), "");
  inv(c, "volume", "step", { delta: 5 });
  r = await c.until((d) => d.volume.state === "error", 3000);
  check("volume: wpctl failing → error with its message, retry offered", r.ms !== null && /failing on purpose/.test(r.d.volume.detail.error)
    && r.d.volume.actions.some((a) => a.id === "retry" && a.enabled), JSON.stringify(r.d?.volume.detail));
  execFileSync("rm", ["-f", join(c.stubDir, "wpctl.fail")]);
  inv(c, "volume", "retry");
  r = await c.until((d) => d.volume.state === "ok", 3000);
  check("volume: retry recovers", r.ms !== null, r.d?.volume.state);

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
    /Ignoring unexpected wl_keyboard\.leave/]);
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
  let r = await c.until((d) => ["network", "bluetooth", "storage", "microphone", "launcher", "layout"].every((k) => d[k].state !== "loading"), 12000);
  check("3b: all settle", r.ms !== null, r.d ? ["network", "bluetooth", "storage", "microphone", "launcher", "layout"].map((k) => `${k} ${r.d[k].state}`).join(", ") : "no dump");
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

  // Storage (stubs): mount, open, refused eject while mounted, unmount, LUKS unlock hand-off, eject.
  r = await c.until((d) => d.storage.state === "ok", 3000);
  check("storage: two removable devices, LUKS one marked", r.ms !== null && r.d.storage.label === "2🔒", r.d?.storage.label);
  inv(c, "storage", "mount", { path: "/dev/sdx1" });
  r = await c.until((d) => d.storage.detail.devices.find((x) => x.path === "/dev/sdx1")?.mountpoint !== "", 3000);
  check("storage: mount (udisksctl mount -b, no user interaction)", r.ms !== null && /udisksctl mount -b \/dev\/sdx1 --no-user-interaction/.test(calls()));
  inv(c, "storage", "open", { path: "/dev/sdx1" });
  check("storage: open the mountpoint (xdg-open)", await waitFor(() => calls().includes("xdg-open /run/media/test/STICK"), 3000) !== null);
  check("storage: no eject while mounted (not offered)", inv(c, "storage", "eject", { path: "/dev/sdx" }) === "refused");
  writeFileSync(join(c.stubDir, "udisksctl.fail"), "");
  inv(c, "storage", "unmount", { path: "/dev/sdx1" });
  r = await c.until((d) => /failing on purpose/.test(d.storage.detail.lastError), 3000);
  check("storage: a failing udisksctl → its message, level notice", r.ms !== null && r.d.storage.level === "notice", r.d?.storage.detail.lastError);
  execFileSync("rm", ["-f", join(c.stubDir, "udisksctl.fail")]);
  inv(c, "storage", "unmount", { path: "/dev/sdx1" });
  r = await c.until((d) => d.storage.detail.devices.find((x) => x.path === "/dev/sdx1")?.mountpoint === "", 3000);
  check("storage: unmount", r.ms !== null);
  inv(c, "storage", "unlock", { path: "/dev/sdy1" });
  check("storage: LUKS unlock hands off to the terminal", await waitFor(() => calls().includes("kitty udisksctl unlock -b /dev/sdy1"), 3000) !== null);
  check("storage: no mount for a locked LUKS device", inv(c, "storage", "mount", { path: "/dev/sdy1" }) === "refused");
  inv(c, "storage", "eject", { path: "/dev/sdx" });
  r = await c.until((d) => d.storage.detail.lastError === "" && d.storage.detail.busy === "", 3000);
  check("storage: eject when unmounted", r.ms !== null && /udisksctl power-off -b \/dev\/sdx/.test(calls()));

  // Microphone (wpctl fallback, its own state), launcher, layout.
  const m = c.dump().microphone;
  check("microphone: reads the default source (separate from volume)", m.state === "ok" && m.label === "70%" && m.detail.sink === "Stub Mic", `${m.state} ${m.label} ${m.detail.sink}`);
  const vol0 = c.dump().volume.label;
  inv(c, "microphone", "toggleMute");
  r = await c.until((d) => d.microphone.state === "muted", 3000);
  check("microphone: mute (volume untouched)", r.ms !== null && r.d.volume.label === vol0 && r.d.volume.state === "ok");
  inv(c, "launcher", "open");
  check("launcher: click runs fuzzel", await waitFor(() => /^fuzzel/m.test(calls()), 3000) !== null);
  const l = c.dump().layout;
  check("layout: Hyprland-only → unavailable under Sway, says so", l.state === "unavailable" && /Hyprland-only/.test(l.detail.error), l.detail.error);

  check("3b: no power command reached the system", stubText(c, "power-calls.log") === "");
  const bad = c.badLogLines([/shellf (network|bluetooth): dry run/, /shellf: \w+ \w+: .*(does not take|no action|disabled)/]);
  check("3b: no unexpected warnings or errors in the log", bad.length === 0, bad.slice(0, 5).join(" | "));
  await c.quit();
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
  check("plain: default presentation, skin loaded", r.d?.presentation.default === "plain" && r.d.skin.ok === true && r.d.skin.error === "",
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

// ---- 8. Missing tools: no wpctl, brightnessctl, pavucontrol or udevadm on PATH, and no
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
  check("missing: openMixer disabled, reason given", mix && !mix.enabled && /pavucontrol is not installed/.test(mix.reason), JSON.stringify(mix));
  check("missing: no launcher → unavailable", d?.launcher.state === "unavailable" && /fuzzel is not installed/.test(d.launcher.detail.error), d?.launcher.detail.error);
  check("missing: no lsblk → storage unavailable", d?.storage.state === "unavailable" && /lsblk/.test(d.storage.detail.error), d?.storage.detail.error);
  const nmtui = d?.network.actions.find((a) => a.id === "nmtui");
  check("missing: no terminal → nmtui hand-off disabled, reason given", nmtui && !nmtui.enabled && /no terminal/.test(nmtui.reason), JSON.stringify(nmtui));
  const bad = m.badLogLines();
  check("missing: no unexpected warnings or errors in the log", bad.length === 0, bad.slice(0, 5).join(" | "));
  await m.quit();
}

// Guards over the whole run: no power command reached a stub, no udevadm left behind.
async function guards(udevBefore) {
  const hits = readdirSync(OUT).filter((f) => f.startsWith("stub-")).filter((f) => existsSync(join(OUT, f, "power-calls.log")));
  check("all instances: no power command was ever run (dry run everywhere)", hits.length === 0, hits.join(", "));
  await waitFor(() => udevadmMonitors() === udevBefore, 3000);
  check("all instances: no udevadm monitor left behind after quit", udevadmMonitors() === udevBefore, `before ${udevBefore}, after ${udevadmMonitors()}`);
}

let UDEV_BEFORE = "0";
Promise.resolve()
  .then(() => { UDEV_BEFORE = udevadmMonitors(); })
  .then(main)
  .then(tray)
  .then(controls)
  .then(stage3b)
  .then(plain)
  .then(missingTools)
  .then(() => guards(UDEV_BEFORE))
  .catch((e) => { log(`HARNESS ERROR ${e.stack}`); process.exitCode = 2; })
  .finally(() => {
    const failed = results.filter((x) => !x.ok);
    writeFileSync(join(OUT, "results.json"), JSON.stringify(results, null, 1));
    log(`\n${results.length - failed.length}/${results.length} checks passed`);
    if (process.exitCode !== 2) process.exitCode = failed.length === 0 ? 0 : 1;
  });
