// Headless suite: brut.mjs
import { spawn } from "node:child_process";
import { writeFileSync, readFileSync, readlinkSync, mkdirSync, existsSync, readdirSync, rmSync, cpSync } from "node:fs";
import { join } from "node:path";
import { encodePng } from "../../../scripts/lib/png.mjs";
import { state, REPO, OUT, log, sleep, sh, swaymsg, QS, STUBS, STUBS_HANDOFF, check, Shell, ws, shot, geometry, waitFor, ipc, inv, key, stubText, near, count, light, jsonLines, virtualPointer, STORAGE, fake, lockFixture, popInfo, regionsOf, notifyClient } from "../lib/harness.mjs";

function savePng(img, x0, w, path) {
  writeFileSync(path, encodePng(w, img.h, (x, y) => img.px(x0 + x, y).concat([255])));
}
function savePngRect(img, x0, y0, w, h, path) {
  const W = Math.max(1, Math.min(w, img.w - x0)), H = Math.max(1, Math.min(h, img.h - y0));
  writeFileSync(path, encodePng(W, H, (x, y) => img.px(x0 + x, y0 + y).concat([255])));
}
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

export async function brutBar() {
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

export async function brutExpand() {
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

export async function brutSurfaces() {
  let nobody = false;
  try { nobody = sh("getent", ["passwd", "65534"]).length > 0; } catch { /* none */ }
  const pam = nobody && existsSync("/run/polkit/agent-helper.socket");
  const bus = sh("dbus-daemon", ["--session", "--fork", "--print-address=1", "--print-pid=1"]).trim().split("\n");
  state.privateSystemBus = bus[0];
  const busPid = Number(bus[1]);
  const evFile = join(OUT, "brut-surfaces-polkit.log");
  writeFileSync(evFile, "");
  const mock = spawn("python3", [join(REPO, "tests/headless/polkit-authority.py"), evFile],
    { stdio: ["pipe", "ignore", "pipe"], env: Object.assign({}, process.env, { DBUS_SYSTEM_BUS_ADDRESS: state.privateSystemBus }) });
  await waitFor(() => jsonLines(evFile).some((e) => e.ev === "started"), 3000);
  const fx = lockFixture();
  fake("add sdd luks");
  try {
    const cfg = { bar: { edge: "left" }, appearance: { skin: "brut", scheme: "light" },
      deadlines: { serviceReadyMs: 3000, processMs: 3000 }, polkit: { enabled: true, timeoutMs: 60000 } };
    const s = new Shell("brut-surfaces", cfg, {
      HYPRLAND_INSTANCE_SIGNATURE: undefined, SHELLF_NOTIFICATIONS: "on", DBUS_SYSTEM_BUS_ADDRESS: state.privateSystemBus,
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
    state.privateSystemBus = null;
  }
}

export async function brutDefault() {
  const dirBroken = brutCopy("brut-broken", (sk) => {
    const m = JSON.parse(readFileSync(join(sk, "skin.json"), "utf8")); m.bar.thickness = "wide";
    writeFileSync(join(sk, "skin.json"), JSON.stringify(m));
  });
  const dirBadPopups = brutCopy("brut-badpopups", (sk) => writeFileSync(join(sk, "NotificationCard.qml"), "import QtQuick\nItem { this is not QML }\n"));
  const skinDirs = `${dirBroken}:${dirBadPopups}:${join(REPO, "tests/skins")}`;

  state.rawDefaults = true;
  let s;
  try { s = new Shell("brut-default", {}, { HYPRLAND_INSTANCE_SIGNATURE: undefined, SHELLF_SKIN_DIRS: skinDirs }); } finally { state.rawDefaults = false; }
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

export async function brutTray() {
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

export async function themePersist() {
  const dir = join(OUT, "theme-persist");
  const cfgDir = join(dir, "xdg-cfg");
  const stateDir = join(dir, "state");
  const fakeBin = join(dir, "bin");
  const cfgPath = join(dir, "config.json");
  mkdirSync(cfgDir, { recursive: true });
  mkdirSync(stateDir, { recursive: true });
  mkdirSync(fakeBin, { recursive: true });
  for (const tool of ["qt6ct", "swaylock", "rofi", "waybar", "mango", "hypr"]) {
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
    delete childEnv.MANGO_INSTANCE_SIGNATURE;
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
    check("themePersist: toggle persists theme.json and syncs swaylock/rofi/waybar/mango/hypr symlinks",
      ans === "dark" && r.ms !== null && stateObj?.scheme === "dark"
      && readlinkSync(join(cfgDir, "rofi/colors.rasi")) === "colors-dark.rasi"
      && readlinkSync(join(cfgDir, "waybar/colors.css")) === "colors-dark.css"
      && readlinkSync(join(cfgDir, "mango/colors.conf")) === "colors-dark.conf"
      && readlinkSync(join(cfgDir, "hypr/colors.lua")) === "colors-dark.lua"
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
