// The world a spec's shells live in: headless Sway, one virtual pointer and keyboard, and a
// private "system" bus with fake services. Nothing here reaches the host's services.
import { spawn } from "node:child_process";
import { writeFileSync, readFileSync, mkdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { REPO, OUT, sh, jsonLines, eventually, sleep } from "./core.mjs";

const H = join(REPO, "tests/headless");
export const OUTPUT = "HEADLESS-1";
export const QS = sh("sh", ["-c", "command -v qs"]).trim();   // absolute: an instance may get a minimal PATH
export const swaymsg = (...args) => sh("swaymsg", args);
export const swayGet = (what) => JSON.parse(sh("swaymsg", ["-r", "-t", what]));
export const screen = () => swayGet("get_outputs").find((o) => o.name === OUTPUT).rect;
export const usable = () => swayGet("get_workspaces").find((w) => w.output === OUTPUT && w.visible)?.rect;
export const focusedWorkspace = () => swayGet("get_workspaces").find((w) => w.focused)?.name;

const children = [];
export function child(cmd, args, opts = {}) {
  const p = spawn(cmd, args, Object.assign({ stdio: ["pipe", "pipe", "pipe"] }, opts));
  p.text = "";
  for (const s of [p.stdout, p.stderr]) s?.on("data", (x) => { p.text += x; });
  p.stdin?.on("error", () => { /* it ended first */ });
  p.gone = new Promise((r) => p.on("exit", r));
  p.tell = (line) => p.stdin.write(line + "\n");
  children.push(p);
  return p;
}
export function endWorld() {
  for (const p of children) { try { p.kill(); } catch { /* gone */ } }
  for (const pid of busPids) { try { process.kill(pid); } catch { /* gone */ } }
}

// ---- input
let vin = null;
async function input(line) {
  if (!vin) {
    const r = screen();
    vin = child("python3", [join(H, "vinput.py"), String(r.width), String(r.height)]);
    await eventually("the virtual pointer and keyboard are ready", () => /^ready$/m.test(vin.text) || (vin.exitCode !== null && Promise.reject(new Error(vin.text))), 8000);
  }
  const acks = () => (vin.text.match(/^ok$/gm) ?? []).length, n = acks();
  vin.tell(line);
  await eventually(`input "${line.split(" ")[0]}" is sent`, () => acks() > n, 10000);
}
export const startInput = () => input("key Escape");
export const key = async (name) => { await input(`key ${name}`); await sleep(40); };
export const type = (text) => input(`type ${text}`);
const at = (p) => `${Math.round(p.x)} ${Math.round(p.y)}`;
export const pointer = {
  used: false,
  async click(p, button = "left") { this.used = true; await input(`click ${at(p)} ${button}`); },
  async move(p) { this.used = true; await input(`move ${at(p)}`); },
  async wheel(p, notches) { this.used = true; await input(`wheel ${at(p)} ${notches}`); },
};

// ---- buses and fake services
const busPids = [];
export function newBus() {
  const [addr, pid] = sh("dbus-daemon", [`--config-file=${join(H, "bus.conf")}`, "--fork", "--print-address=1", "--print-pid=1"]).trim().split("\n");
  busPids.push(Number(pid));
  return { addr, stop: () => { try { process.kill(Number(pid)); } catch { /* gone */ } } };
}
export const world = { bus: null, fakes: {} };
let n = 0;
// Fakes that log JSON events (nm, udisks, polkit) say "started"; the read-only ones touch a file.
const LOGGING = ["nm", "udisks", "polkit"];
export async function startFake(name, bus = world.bus) {
  const file = join(OUT, `fake-${name}-${++n}`);
  const p = child("python3", [join(H, `fakes/${name}.py`), file], { env: Object.assign({}, process.env, { DBUS_SYSTEM_BUS_ADDRESS: bus.addr }) });
  p.events = () => (LOGGING.includes(name) ? jsonLines(file) : []);
  await eventually(`fake ${name} starts: ${p.text}`, () => (LOGGING.includes(name) ? p.events().some((e) => e.ev === "started") : existsSync(file)), 8000);
  return p;
}
export async function startWorld(needs) {
  world.bus = newBus();
  await Promise.all(needs.map(async (name) => { world.fakes[name] = await startFake(name); }));
}

// ---- ordinary windows, so there is something to click, switch to and list
export async function appWindow(title, { color = "#336699", width = 400, height = 300 } = {}) {
  const dir = join(OUT, `window-${title.replace(/\W/g, "")}-${++n}`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "shell.qml"), `import QtQuick\nimport Quickshell\nFloatingWindow { title: ${JSON.stringify(title)}; color: "${color}"; implicitWidth: ${width}; implicitHeight: ${height}\n`
    + "  MouseArea { anchors.fill: parent; acceptedButtons: Qt.AllButtons; onPressed: console.info('PRESSED') } }\n");
  const w = child(QS, ["-p", dir], { env: Object.assign({}, process.env, { HYPRLAND_INSTANCE_SIGNATURE: "" }) });
  const node = () => { const f = (x) => (x.pid === w.pid ? x : [...(x.nodes ?? []), ...(x.floating_nodes ?? [])].map(f).find(Boolean)); return f(swayGet("get_tree")); };
  await eventually(`window ${title} maps`, node, 10000);
  w.rect = () => node()?.rect;
  w.presses = () => (w.text.match(/PRESSED/g) ?? []).length;
  w.toWorkspace = (name) => swaymsg(`[pid=${w.pid}]`, "move", "container", "to", "workspace", name);
  w.close = async () => { w.kill(); await w.gone; };
  return w;
}

// ---- the picture on the output: only ever compared with an earlier one, never with a colour
export function picture() {
  const file = join(OUT, "picture.ppm");
  sh("grim", ["-t", "ppm", "-o", OUTPUT, file]);
  const buf = readFileSync(file);
  const [, w] = buf.toString("latin1", 0, 64).split(/\s+/).map(Number);
  const start = buf.indexOf("255\n", 0, "latin1") + 4;
  return { differsFrom: (o) => !buf.equals(o.buf), buf, at: (p) => [0, 1, 2].map((i) => buf[start + (Math.round(p.y) * w + Math.round(p.x)) * 3 + i]).join() };
}
export const snapshotPng = (name) => sh("grim", ["-o", OUTPUT, join(OUT, `${name}.png`)]);
