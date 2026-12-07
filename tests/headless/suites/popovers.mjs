// Headless suite: popovers.mjs
import { spawn } from "node:child_process";
import { writeFileSync, readFileSync, mkdirSync, rmSync, cpSync } from "node:fs";
import { join } from "node:path";
import { rows as popoverRows } from "../../../presentation/common/popover.mjs";
import { state, REPO, OUT, log, sleep, sh, swaymsg, QS, check, Shell, usableRect, shot, waitFor, ipc, inv, key, stubText, near, virtualPointer, clickRecorder, popInfo, UICFG, TOKENS, regionsOf, rgb } from "../lib/harness.mjs";

const fkey = (a) => a.id + (a.arg !== undefined ? " " + JSON.stringify(a.arg) : "");
const focusOrder = (c) => popoverRows(c.actions, c.detail.sections).filter((r) => r.action && r.action.enabled).map((r) => fkey(r.action));

function colourWindow() {
  const dir = join(OUT, "colour-window");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "shell.qml"), "import QtQuick\nimport Quickshell\nFloatingWindow { implicitWidth: 1280; implicitHeight: 720; color: \"#ff00ff\" }\n");
  return spawn(QS, ["-p", dir], { stdio: "ignore", env: Object.assign({}, process.env, { HYPRLAND_INSTANCE_SIGNATURE: "" }) });
}

export async function inBarExpansion() {
  const W = 1280, H = 720, T = TOKENS.bar.expanded, PW = TOKENS.bar.panelWidth;
  const pad = TOKENS.space.barPad.expanded, lift = TOKENS.motion.lift;
  const s = new Shell("inbar", UICFG(), { HYPRLAND_INSTANCE_SIGNATURE: undefined });
  let r = await s.until((d) => d.tokens?.ok && regionsOf(d).length > 0 && d.volume.state === "ok" && d.battery.state !== "loading", 8000);
  if (!check("in-bar: built-in UI active", r.ms !== null, JSON.stringify(r.d?.tokens))) { await s.quit(); return; }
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
  await vp.click(T + 12, 400);
  await waitFor(() => rec.presses() > prePress, 2000);
  check("in-bar: clicks outside the collapsed bar strip pass through the input mask to windows underneath", rec.presses() === prePress + 1, `${rec.presses() - prePress}`);

  // Open by a click on the battery region.
  const bat0 = reg(before.d, "battery");
  const logBefore = (popInfo(before.d).widthLog ?? []).length;
  await vp.click(Math.round(T / 2), Math.round(bat0.y + bat0.height / 2));
  r = await s.until((d) => popInfo(d).mode === "inBar" && popInfo(d).phase === "open", 3000);
  await sleep(300);
  let d = s.dump(), pi = popInfo(d);
  if (!check("in-bar: click on battery expands it in the bar's window", r.ms !== null && pi.component === "battery", JSON.stringify(pi).slice(0, 200))) { vp.stdin.end(); rec.kill(); await s.quit(); return; }
  const wl = pi.widthLog.slice(logBefore);
  check("in-bar: the window stays at output width with zero resizes on open", wl.length === 0 && pi.barWidth === W && d.popovers[0]?.wide === true, JSON.stringify({ wl, barWidth: pi.barWidth, pop: d.popovers[0] }));
  check("in-bar: the exclusive zone and a tiled window did not change", JSON.stringify(usableRect("HEADLESS-1")) === before.zone && winRect() === before.win,
    `${JSON.stringify(usableRect("HEADLESS-1"))} ${winRect()}`);
  check("in-bar: the panel expands at barPad to panelWidth with shadow",
    pi.panel.x === pad + lift[0] && Math.round(pi.panel.width) === PW && pi.panel.y >= 0 && pi.panel.y + pi.panel.height <= H,
    `panel ${JSON.stringify(pi.panel)}`);
  const batImg = shot("inbar-battery", "HEADLESS-1");
  const bg = rgb(TOKENS.schemes.light.color.invertedFill);
  const bx0 = Math.round(pi.panel.x) + 8, bx1 = Math.min(Math.round(pi.panel.x) + T - 12, Math.round(pi.panel.x + pi.panel.width) - 8);
  const by0 = Math.round(pi.panel.y) + 8, by1 = Math.round(pi.panel.y + pi.panel.height) - 8;
  let batFg = 0;
  for (let py = by0; py < by1; py++) {
    for (let px = bx0; px < bx1; px++) {
      if (!near(batImg.px(px, py), bg, 35)) batFg++;
    }
  }
  check("in-bar: battery expanded panel content in the bar column is not occluded by SystemTile plate",
    batFg > 80, JSON.stringify({ batFg, bx0, bx1, by0, by1 }));
  const outside = shot("inbar-battery-chk", "HEADLESS-1").px(800, 400);
  check("in-bar: beyond the panel is see-through and 9-slice shadow is ready",
    near(outside, under) && pi.shadow.ready && pi.shadow.visible, JSON.stringify({ outside, under, shadow: pi.shadow }));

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
  await vp.click(T + 12, 400);
  await waitFor(() => rec.presses() > presses0, 2000);
  check("in-bar: the next click near the bar passes through again", rec.presses() === presses0 + 1, `${rec.presses() - presses0}`);

  // Bottom module (power): panel stays anchored to bottom within output; Esc closes.
  const pw0 = reg(d, "power");
  ipc(s, "popover", "power", "HEADLESS-1");
  r = await s.until((x) => popInfo(x).phase === "open" && popInfo(x).component === "power", 3000);
  await sleep(300);
  d = s.dump(); pi = popInfo(d);
  check("in-bar: a bottom module grows upward to its bottom and stays on output",
    r.ms !== null && pi.panel.y + pi.panel.height <= H && pi.panel.y >= 0 && Math.abs((pi.panel.y + pi.panel.height) - (pw0.y + pw0.height)) <= 2,
    JSON.stringify({ panel: pi.panel, pw0 }));
  shot("inbar-power", "HEADLESS-1");
  key("Escape");
  r = await s.until((x) => popInfo(x).mode === undefined, 3000);
  check("in-bar: Esc closes it", r.ms !== null);

  // Switching modules while one is open keeps window width at W with zero resizes.
  await sleep(400);
  const n0 = cycles(s.dump()).length;
  ipc(s, "popover", "clock", "HEADLESS-1");
  await s.until((x) => popInfo(x).phase === "open" && popInfo(x).component === "clock", 3000);
  ipc(s, "popover", "network", "HEADLESS-1");
  r = await s.until((x) => popInfo(x).phase === "open" && popInfo(x).component === "network", 3000);
  await sleep(300);
  pi = popInfo(r.d ?? s.dump());
  check("in-bar: switched module panel stays on the output", r.ms !== null && pi.panel.y >= 0 && pi.panel.y + pi.panel.height <= H, JSON.stringify(pi.panel));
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

  // appearance.motion: reduced fades without moving; none is instant.
  for (const motion of ["reduced", "none"]) {
    const m = new Shell(`inbar-${motion}`, UICFG({ appearance: { motion } }), { HYPRLAND_INSTANCE_SIGNATURE: undefined });
    r = await m.until((x) => x.tokens?.ok && x.volume.state === "ok", 8000);
    await sleep(600);
    const seen = [], c0 = cycles(m.dump()).length;
    ipc(m, "popover", "battery", "HEADLESS-1");
    const t0 = Date.now();
    while (Date.now() - t0 < 1200) { const q = popInfo(m.dump()); if (q.mode === "inBar") seen.push([q.progress, q.fade, q.phase]); if (q.phase === "open") break; await sleep(15); }
    const progs = new Set(seen.filter((x) => x[2] !== "widening").map((x) => x[0]));
    const fades = seen.filter((x) => x[2] === "opening").map((x) => x[1]);
    check(`motion ${motion}: the geometry never moves (only 0 or 1)${motion === "reduced" ? "; it fades in" : "; no fade"}`,
      [...progs].every((v) => v === 1) && (motion === "reduced" ? fades.some((f) => f > 0 && f < 1) || fades.length === 0 : fades.every((f) => f === 1)),
      JSON.stringify(seen.slice(0, 8)));
    ipc(m, "popover", "battery", "HEADLESS-1");
    await m.until((x) => popInfo(x).mode === undefined, 2000);
    await sleep(400);
    const c = cycles(m.dump()).slice(c0);
    check(`motion ${motion}: one cycle, zero resizes`, c.length === 0 && m.dump().popovers[0]?.width === W, JSON.stringify(c));
    await m.quit();
  }
}

export async function levelSet() {
  const cfg = UICFG({ deadlines: { serviceReadyMs: 1500, processMs: 15000 } });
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

  const bad = s.badLogLines([/shellf: (volume|brightness) set: /]);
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

export async function maskClickThrough() {
  const rec = clickRecorder();
  await waitFor(() => JSON.stringify(swaymsg("-t", "get_tree")).includes(`"pid":${rec.pid},`), 8000);
  const vp = virtualPointer();
  await waitFor(() => /ready/.test(vp.out), 5000);
  try {
    for (const edge of ["left", "right"]) {
      const s = new Shell(`mask-${edge}`, UICFG({ bar: { edge }, appearance: { scheme: "light" } }), { HYPRLAND_INSTANCE_SIGNATURE: undefined });
      let r = await s.until((d) => d.tokens?.ok && regionsOf(d).length > 0 && d.volume.state === "ok", 8000);
      if (!check(`mask (${edge}): ui ready`, r.ms !== null)) { await s.quit(); continue; }
      await sleep(500);
      const clickThrough = async (x, label) => {
        const p0 = rec.presses();
        await vp.click(x, 400);
        await waitFor(() => rec.presses() > p0, 2000);
        check(`mask (${edge}, ${label}): click at x=${x} passes through`, rec.presses() === p0 + 1, `${rec.presses() - p0}`);
      };
      const tExp = r.d.bar.thickness;
      await clickThrough(edge === "left" ? tExp + 8 : 1280 - (tExp + 8), `${tExp}px collapsed`);
      ipc(s, "bar", "compact");
      const rCmp = await s.until((d) => d.bar.compact === true && d.bar.thickness < tExp, 3000);
      const tCmp = rCmp.d?.bar.thickness ?? tExp;
      await sleep(300);
      await clickThrough(edge === "left" ? tCmp + 8 : 1280 - (tCmp + 8), `${tCmp}px compact`);
      ipc(s, "popover", "battery", "HEADLESS-1");
      await s.until((d) => popInfo(d).phase === "open", 3000);
      const pOpen = rec.presses();
      await vp.click(800, 400);
      r = await s.until((d) => popInfo(d).phase === undefined, 3000);
      check(`mask (${edge}): click outside open panel closes it without leaking`, r.ms !== null && rec.presses() === pOpen, `${rec.presses() - pOpen}`);
      await sleep(300);
      await clickThrough(edge === "left" ? tCmp + 8 : 1280 - (tCmp + 8), `${tCmp}px after close`);
      await s.quit();
    }
  } finally {
    vp.stdin.end();
    rec.kill();
  }
}

export async function seeThrough() {
  const win = colourWindow();
  try {
    await sleep(2500);
    const magenta = (px) => px[0] > 200 && px[1] < 60 && px[2] > 200;
    for (const edge of ["left", "right"]) {
      const s = new Shell(`see-through-${edge}`, { appearance: { motion: "full" }, bar: { edge } }, { HYPRLAND_INSTANCE_SIGNATURE: undefined });
      await s.until((d) => d.tokens?.ok && regionsOf(d).length > 0 && d.volume.state === "ok", 8000);
      await sleep(800);
      const far = edge === "left" ? [1100, 600] : [180, 600];
      const restImg = shot(`see-through-${edge}-rest`, "HEADLESS-1");
      const rest = restImg.px(far[0], far[1]);
      const decInfo = s.dump().regions.find((x) => x.output === "HEADLESS-1")?.tiles?.find((t) => t.decor && !t.hidden && t.height > 0);
      const barSpacerPx = decInfo
        ? restImg.px(edge === "left" ? 18 : restImg.w - 18, Math.round(decInfo.y + decInfo.height / 3))
        : null;
      const seen = [];
      ipc(s, "popover", "workspace", "HEADLESS-1");
      for (let i = 0; i < 6; i++) { seen.push(["opening", shot(`see-through-${edge}-o${i}`, "HEADLESS-1").px(far[0], far[1])]); await sleep(40); }
      await s.until((d) => popInfo(d).phase === "open", 3000);
      await sleep(500);
      const pi = popInfo(s.dump());
      const img = shot(`see-through-${edge}-open`, "HEADLESS-1");
      const beside = edge === "left" ? [Math.round(pi.panel.x + pi.panel.width + 60), Math.round(pi.panel.y + 30)] : [Math.round(pi.panel.x - 60), Math.round(pi.panel.y + 30)];
      seen.push(["open far", img.px(far[0], far[1])], ["open beside", img.px(beside[0], beside[1])]);
      ipc(s, "popover", "workspace", "HEADLESS-1");
      for (let i = 0; i < 6; i++) { seen.push(["closing", shot(`see-through-${edge}-c${i}`, "HEADLESS-1").px(far[0], far[1])]); await sleep(30); }
      await s.until((d) => popInfo(d).phase === undefined, 3000);
      const bad = seen.filter(([, px]) => !magenta(px));
      check(`expansion see-through (${edge}): the screen outside the bar and panel shows what is under it while opening, open and closing`,
        magenta(rest) && (barSpacerPx === null || near(barSpacerPx, [0, 0, 0], 10)) && bad.length === 0, JSON.stringify({ rest, barSpacerPx, seen: seen.map(([k, px]) => `${k}:${px.join(",")}`) }));
      await s.quit();
      const seeLogs = s.badLogLines();
      check(`expansion see-through (${edge}): no unexpected warnings`, seeLogs.length === 0, seeLogs.slice(0, 4).join(" | "));
    }
  } finally { win.kill(); }
}
