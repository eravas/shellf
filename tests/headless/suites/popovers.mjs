// Headless suite: popovers.mjs
import { spawn } from "node:child_process";
import { writeFileSync, readFileSync, mkdirSync, existsSync, rmSync, cpSync } from "node:fs";
import { join } from "node:path";
import { rows as popoverRows } from "../../../presentation/common/popover.mjs";
import { state, REPO, OUT, log, sleep, sh, swaymsg, QS, check, Shell, usableRect, shot, geometry, waitFor, ipc, inv, key, stubText, near, count, light, clickRecorder, virtualPointer, fake, popInfo, SKINCFG, regionsOf } from "../lib/harness.mjs";

const STICKS = ["sdf", "sdg", "sdh", "sdi", "sdj", "sdk", "sdl", "sdm", "sdn", "sdo", "sdp", "sdq"];   // enough sections to scroll
const fkey = (a) => a.id + (a.arg !== undefined ? " " + JSON.stringify(a.arg) : "");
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

function colourWindow() {
  const dir = join(OUT, "colour-window");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "shell.qml"), "import QtQuick\nimport Quickshell\nFloatingWindow { implicitWidth: 1280; implicitHeight: 720; color: \"#ff00ff\" }\n");
  return spawn(QS, ["-p", dir], { stdio: "ignore", env: Object.assign({}, process.env, { HYPRLAND_INSTANCE_SIGNATURE: "" }) });
}

export async function popoverLooks() {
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

export async function inBarExpansion() {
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

export async function levelSet() {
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

export async function popoverCoreHost() {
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

export async function popoverCompare() {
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

export async function maskClickThrough() {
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

export async function shadowFramesEdge() {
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

export async function seeThrough() {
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
