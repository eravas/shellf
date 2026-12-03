// Tier A driver. Runs *inside* a headless Sway (see run.sh) and drives test instances of
// the shell through `qs ipc`. It decides pass/fail itself and ends every instance with the
// shell's IPC quit(), so the three outcomes are distinct:
//   exit 0 = all checks passed, 1 = a check failed, 2 = harness error,
//   and run.sh's outer `timeout` (exit 124) = something hung.
// Env: REPO (repo root), OUT (artifact dir), QUICK=1 skips the minute-boundary clock check.
import { spawn, execFileSync } from "node:child_process";
import { writeFileSync, readFileSync, renameSync, mkdirSync } from "node:fs";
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

function check(name, ok, msg = "") {
  results.push({ name, ok, msg });
  log(`${ok ? "ok  " : "FAIL"} ${name}${msg ? `: ${msg}` : ""}`);
  return ok;
}

class Shell {
  constructor(tag, config, env = {}, cfgPath = null) {
    this.tag = tag;
    this.cfgPath = cfgPath ?? join(OUT, `${tag}.config.json`);
    this.logPath = join(OUT, `${tag}.qs.log`);
    if (config !== null) writeFileSync(this.cfgPath, JSON.stringify(config));
    const childEnv = Object.assign({}, process.env, { SHELLF_CONFIG: this.cfgPath }, env);
    for (const [k, v] of Object.entries(env)) if (v === undefined) delete childEnv[k];
    this.started = Date.now();
    this.proc = spawn("qs", ["-p", REPO], { env: childEnv, stdio: ["ignore", "pipe", "pipe"] });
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
    const known = [/built against Qt/, /register with host portal/, ...allow];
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
  const a = whiteShare(img, inBar), b = whiteShare(img, outside);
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
  check("main: no actions on the read-only contracts",
    [d0.clock, d0.battery, d0.network, d0.config, ...d0.workspaces].every((c) => c.actions.length === 0));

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

main()
  .then(tray)
  .catch((e) => { log(`HARNESS ERROR ${e.stack}`); process.exitCode = 2; })
  .finally(() => {
    const failed = results.filter((x) => !x.ok);
    writeFileSync(join(OUT, "results.json"), JSON.stringify(results, null, 1));
    log(`\n${results.length - failed.length}/${results.length} checks passed`);
    if (process.exitCode !== 2) process.exitCode = failed.length === 0 ? 0 : 1;
  });
