// Shared harness utilities, fake-service lifecycle, and Sway/IPC helpers for headless tests.
import { spawn, execFileSync } from "node:child_process";
import { writeFileSync, readFileSync, renameSync, mkdirSync, existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

export const state = { comp: null, privateSystemBus: null, nmBus: null, udevBefore: "0" };



export const REPO = process.env.REPO;
export const OUT = process.env.OUT;
mkdirSync(OUT, { recursive: true });
export const results = [];
export const log = (s) => { process.stdout.write(s + "\n"); };
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function sh(cmd, args, timeout = 5000) {
  return execFileSync(cmd, args, { timeout, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}
export const swaymsg = (...args) => JSON.parse(sh("swaymsg", ["-r", ...args]));
export const QS = sh("sh", ["-c", "command -v qs"]).trim(); // absolute: an instance may get a minimal PATH
export const STUBS = join(REPO, "tests/headless/stubs"), STUBS_HANDOFF = join(REPO, "tests/headless/stubs-handoff");
export const udevadmMonitors = () => { try { return sh("pgrep", ["-cf", "udevadm monitor --kernel --subsystem-match=backlight"]).trim(); } catch { return "0"; } };


export function check(name, ok, msg = "") {
  if (state.comp) name = `[compositor ${state.comp}] ${name}`;
  results.push({ name, ok, msg });
  log(`${ok ? "ok  " : "FAIL"} ${name}${msg ? `: ${msg}` : ""}`);
  return ok;
}


export function withComp(config) {
  if (!config || typeof config !== "object") return config;
  return state.comp ? Object.assign({}, config, { compositor: state.comp }) : config;
}
export class Shell {
  constructor(tag, config, env = {}, cfgPath = null, repo = REPO) {
    if (state.comp) tag = `${tag}-comp-${state.comp}`;
    config = withComp(config);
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
      PATH: `${STUBS}:${STUBS_HANDOFF}:${process.env.PATH}`,
    }, env, {
      // Always dry: a test that turned it off would also sync its theme into the real ~/.config.
      SHELLF_DRY_RUN: "1",
      // Network actions alone run for real, only where the system bus is the fake NetworkManager's (wifiJoin).
      SHELLF_NETWORK_FAKE: state.nmBus && env.DBUS_SYSTEM_BUS_ADDRESS === state.nmBus ? "1" : "0",
      SHELLF_POLKIT: state.privateSystemBus && env.DBUS_SYSTEM_BUS_ADDRESS === state.privateSystemBus ? "on" : "off",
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
    if (typeof obj !== "string") obj = withComp(obj);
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

export const ws = (d, output) => (d?.workspaces ?? []).find((w) => w.output === output) ?? null;

// Usable area of the workspace on an output: sway subtracts layer-shell exclusive zones.
export function usableRect(output) {
  const w = swaymsg("-t", "get_workspaces").find((x) => x.output === output && x.visible);
  return w ? w.rect : null;
}

// grim's PPM is trivial to parse: "P6\n<w> <h>\n255\n" then RGB bytes.
export function shot(name, output) {
  if (state.comp) name = `${name}-comp-${state.comp}`;
  const path = join(OUT, `${name}.ppm`);
  sh("grim", ["-t", "ppm", "-o", output, path]);
  const buf = readFileSync(path);
  const header = buf.toString("latin1", 0, 64).split(/\s+/);
  const w = +header[1], h = +header[2];
  const offset = buf.indexOf("255\n", 0, "latin1") + 4;
  return { w, h, px: (x, y) => { const i = offset + (y * w + x) * 3; return [buf[i], buf[i + 1], buf[i + 2]]; } };
}
// Share of rows where the pixel at column x isn't the black Sway background.
export function barShare(img, x) {
  let n = 0;
  for (let y = 0; y < img.h; y += 4) { const [r, g, b] = img.px(x, y); if (r + g + b > 30) n++; }
  return n / Math.ceil(img.h / 4);
}
export function barRowShare(img, y) {
  let n = 0;
  for (let x = 0; x < img.w; x += 4) { const [r, g, b] = img.px(x, y); if (r + g + b > 30) n++; }
  return n / Math.ceil(img.w / 4);
}
export function whiteShare(img, x) {
  let n = 0;
  for (let y = 0; y < img.h; y += 4) { const [r, g, b] = img.px(x, y); if (r > 240 && g > 240 && b > 240) n++; }
  return n / Math.ceil(img.h / 4);
}

export async function geometry(sh1, edge, thickness, label) {
  const { d } = await sh1.until((x) => x.edge === edge && x.thickness === thickness, 3000);
  await sleep(500); // let sway apply the new exclusive zone
  const out = swaymsg("-t", "get_outputs").find((o) => o.name === "HEADLESS-1");
  const W = out.rect.width, H = out.rect.height;
  const r = usableRect("HEADLESS-1");
  const horiz = edge === "top" || edge === "bottom";
  // The bar reserves its thickness less its inner padding, so the gap to a window isn't doubled.
  const zone = thickness - (d?.bar.compact ? TOKENS.space.barPad.compact : TOKENS.space.barPad.expanded);
  const wantRectOk = horiz
    ? (r && r.y === (edge === "top" ? zone : 0) && r.height === H - zone)
    : (r && r.x === (edge === "left" ? zone : 0) && r.width === W - zone);
  check(`${label}: exclusive zone (${edge}, ${thickness}px bar, ${zone}px reserved)`, wantRectOk, `usable rect ${JSON.stringify(r)}`);
  const img = shot(`bar-${label}`, "HEADLESS-1");
  if (horiz) {
    const inBar = edge === "top" ? Math.floor(thickness / 2) : H - Math.floor(thickness / 2);
    const outside = edge === "top" ? thickness + 4 : H - thickness - 5;
    const a = barRowShare(img, inBar), b = barRowShare(img, outside);
    check(`${label}: bar pixels visible on ${edge}`, a > 0.15 && b < 0.05, `bar row ${a.toFixed(2)}, outside ${b.toFixed(2)}`);
  } else {
    const inBar = edge === "left" ? Math.floor(thickness / 2) : W - Math.floor(thickness / 2);
    const outside = edge === "left" ? thickness + 4 : W - thickness - 5;
    const a = barShare(img, inBar), b = barShare(img, outside);
    check(`${label}: bar pixels visible on ${edge}`, a > 0.25 && b < 0.05, `bar column ${a.toFixed(2)}, outside ${b.toFixed(2)}`);
  }
  return d;
}


export async function waitFor(pred, timeoutMs) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) { if (pred()) return Date.now() - t0; await sleep(100); }
  return null;
}

// Red pixels (the test item's icon) inside the bar's columns.
export function redInBar(img, thickness) {
  let n = 0;
  for (let y = 0; y < img.h; y++) for (let x = 0; x < thickness; x++) {
    const [r, g, b] = img.px(x, y); if (r > 200 && g < 60 && b < 60) n++;
  }
  return n;
}


export const ipc = (s, ...args) => sh("qs", ["ipc", "--pid", String(s.proc.pid), "call", "shellf", ...args]).trim();
export const inv = (s, comp, action, arg = {}) => ipc(s, "invoke", comp, action, JSON.stringify(arg));
// Each wtype run is a new virtual keyboard; Sway moves keyboard focus away and back, and a key
// sent at once can be lost (probe: the first of three was). -s 300 waits before typing.
export const key = (k) => sh("wtype", ["-s", "300", "-k", k]);
export const stubText = (s, f) => { try { return readFileSync(join(s.stubDir, f), "utf8"); } catch { return ""; } };
export const focusedWs = () => swaymsg("-t", "get_workspaces").find((w) => w.focused)?.name;


export const TOKENS = JSON.parse(readFileSync(join(REPO, "presentation/ui/tokens.json"), "utf8"));
export const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
export const near = (p, q, tol = 6) => p.every((v, i) => Math.abs(v - q[i]) <= tol);
export function count(img, x0, x1, pred) {
  let n = 0;
  for (let y = 0; y < img.h; y++) for (let x = x0; x < x1; x++) if (pred(img.px(x, y))) n++;
  return n;
}
export const light = ([r, g, b]) => r > 200 && g > 200 && b > 200;


export const jsonLines = (file) => { try { return readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };

// A window that logs every press it gets, to tell a consumed click from one that went through.
export function clickRecorder() {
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
export function virtualPointer() {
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


export const STORAGE = { bus: null, pid: 0, fake: null, evFile: "" };
export function startStorageBus() {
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
export function stopStorageBus() {
  try { STORAGE.fake.stdin.write("quit\n"); } catch { /* gone */ }
  try { process.kill(STORAGE.pid); } catch { /* gone */ }
}
export const fake = (cmd) => STORAGE.fake.stdin.write(cmd + "\n");
export const fakeEv = () => jsonLines(STORAGE.evFile);
export const descendants = (pid) => { let kids = []; try { kids = sh("pgrep", ["-P", String(pid)]).trim().split("\n").filter(Boolean); } catch { /* none */ }
  return kids.flatMap((k) => [k, ...descendants(k)]); };
export const cmdline = (pid) => { try { return readFileSync(`/proc/${pid}/cmdline`, "utf8").split("\0").join(" "); } catch { return ""; } };


export function lockFixture() {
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


export const popInfo = (d) => d?.popovers.find((p) => p.output === "HEADLESS-1") ?? {};

export const UICFG = (extra = {}) => Object.assign({ bar: { edge: "left", thickness: 96 },
  deadlines: { serviceReadyMs: 1500, processMs: 3000 } }, extra);
export const regionsOf = (d) => d?.regions?.find((x) => x.output === "HEADLESS-1")?.regions ?? [];

export async function guards(udevBefore) {
  const hits = readdirSync(OUT).filter((f) => f.startsWith("stub-")).filter((f) => existsSync(join(OUT, f, "power-calls.log")));
  check("all instances: no power command was ever run (dry run everywhere)", hits.length === 0, hits.join(", "));
  await waitFor(() => udevadmMonitors() === udevBefore, 3000);
  check("all instances: no udevadm monitor left behind after quit", udevadmMonitors() === udevBefore, `before ${udevBefore}, after ${udevadmMonitors()}`);
}

export function notifyClient(tag) {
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
