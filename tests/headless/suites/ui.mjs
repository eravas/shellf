// Headless suite: ui.mjs — verifies the built-in presentation/ui views, tokens, fallback, patterns, and theme persistence.
import { spawn } from "node:child_process";
import { writeFileSync, readFileSync, readlinkSync, mkdirSync, existsSync, cpSync } from "node:fs";
import { join } from "node:path";
import { encodePng } from "../../../scripts/lib/png.mjs";
import {
  REPO, OUT, state, sleep, sh, swaymsg, QS, STUBS, STUBS_HANDOFF, check, Shell, ws, shot,
  waitFor, ipc, inv, key, stubText, near, jsonLines, virtualPointer, STORAGE, fake,
  lockFixture, popInfo, regionsOf, notifyClient, TOKENS, rgb, UICFG, geometry,
} from "../lib/harness.mjs";

const EXPECTED_VIEW = {
  clock: "Clock.qml", workspace: "Workspace.qml", taskbar: "Taskbar.qml",
  storage: "Storage.qml", tray: "Tray.qml", notifications: "Notifications.qml",
  battery: "DockRow.qml", volume: "DockRow.qml", microphone: "DockRow.qml",
  brightness: "DockRow.qml", network: "DockRow.qml", bluetooth: "DockRow.qml",
  power: "Power.qml", theme: "Theme.qml", layout: "Small.qml", wallpaper: "Small.qml",
  polkit: "Small.qml", config: "Small.qml",
};

function savePng(img, x0, w, path) {
  writeFileSync(path, encodePng(w, img.h, (x, y) => img.px(x0 + x, y).concat([255])));
}
function savePngRect(img, x0, y0, w, h, path) {
  const W = Math.max(1, Math.min(w, img.w - x0)), H = Math.max(1, Math.min(h, img.h - y0));
  writeFileSync(path, encodePng(W, H, (x, y) => img.px(x0 + x, y0 + y).concat([255])));
}

export async function uiBar() {
  const allow = [];
  for (const scheme of ["light", "dark"]) {
    for (const edge of ["left", "right"]) {
      const s = new Shell(`ui-${scheme}-${edge}`, UICFG({ bar: { edge }, appearance: { scheme } }),
        { HYPRLAND_INSTANCE_SIGNATURE: undefined });
      let r = await s.until((d) => d.tokens?.ok && !d.tokens?.fallback && regionsOf(d).length > 0 && d.volume.state === "ok", 8000);
      if (!check(`ui ${scheme} ${edge}: tokens loaded cleanly without fallback or notices`,
        r.ms !== null && (r.d.tokens.notices ?? []).length === 0,
        JSON.stringify(r.d?.tokens ?? {}).slice(0, 300))) { await s.quit(); continue; }

      for (const compact of [false, true]) {
        if (compact) {
          ipc(s, "bar", "compact");
          r = await s.until((d) => d.bar.compact === true && d.bar.thickness === TOKENS.bar.compact, 3000);
        }
        await sleep(700);
        const d = s.dump();
        const T = compact ? TOKENS.bar.compact : TOKENS.bar.expanded;
        const tag = `ui ${scheme} ${edge} ${T}`;
        const regs = regionsOf(d);
        const reg = (n) => regs.find((x) => x.name === n);
        check(`${tag}: thickness matches tokens; every region maps to expected presentation/ui view`,
          d.bar.thickness === T && regs.every((x) => x.view === EXPECTED_VIEW[x.name]),
          JSON.stringify(regs.map((x) => [x.name, x.view])));

        const info = d.regions.find((x) => x.output === "HEADLESS-1");
        const decTile = (info.tiles ?? []).find((t) => t.decor);
        const sysTile = (info.tiles ?? []).find((t) => t.type === "system");
        const powTile = (info.tiles ?? []).find((t) => t.type === "power");
        const thmTile = (info.tiles ?? []).find((t) => t.type === "theme");
        check(`${tag}: system, standalone power/theme, and collapsible decor tile rendered between regions`,
          Boolean(sysTile && sysTile.view === "SystemTile.qml" && powTile?.view === "Power.qml" && thmTile?.view === "Theme.qml"
            && decTile && !decTile.hidden && decTile.height > 0 && sysTile.y >= decTile.y + decTile.height),
          JSON.stringify({ tiles: (info.tiles ?? []).map((t) => [t.id, t.type, t.view, t.y, t.height, t.hidden]) }));

        const img = shot(`ui-${scheme}-${T}-${edge}`, "HEADLESS-1");
        const x0 = edge === "left" ? 0 : img.w - T;
        savePng(img, x0, T, join(OUT, `ui-${scheme}-${T}-${edge}.png`));
        const C = TOKENS.schemes[scheme].color;
        const wantGround = [0, 0, 0]   // the bar ground is transparent (tokens: color.transparent);
        const ground = img.px(x0 + Math.round(T / 2) - 12, Math.round(decTile.y + decTile.height / 3));
        const scanBox = (box, want, tol) => {
          let n = 0;
          const bx0 = Math.max(0, Math.floor(box.x)), bx1 = Math.min(img.w, Math.ceil(box.x + box.width));
          const by0 = Math.max(0, Math.floor(box.y)), by1 = Math.min(img.h, Math.ceil(box.y + box.height));
          for (let py = by0; py < by1; py++) {
            for (let px = bx0; px < bx1; px++) {
              if (near(img.px(px, py), want, tol)) n++;
            }
          }
          return n;
        };
        const wsBgPx = scanBox(reg("workspace"), rgb(C.alt), 10);
        const glyphPx = scanBox(reg("workspace"), rgb(C.accent), 12);
        const clockBox = reg("clock");
        const clockFill = scanBox(clockBox, rgb(scheme === "light" ? C.surface : C.well), 10) / (clockBox.width * clockBox.height);
        check(`${tag}: ground, workspace altFill, current slot glyph ink, and clock fill (surface in light, well in dark) match scheme colours`,
          near(ground, wantGround, 10) && wsBgPx > 0 && glyphPx > 0 && clockFill > 0.3,
          JSON.stringify({ ground, wantGround, wsBgPx, glyphPx, clockFill }));
        if (!compact) {
          const strip = Object.assign({}, reg("workspace"), { height: TOKENS.space.strip.height });
          const stripPx = scanBox(strip, rgb(C.recess), 4) / (strip.width * strip.height);
          check(`${tag}: the WRK strip is the scheme's recess`, stripPx > 0.4, stripPx.toFixed(2));
        }
      }
      const bad = s.badLogLines(allow);
      check(`ui ${scheme} ${edge}: no warnings at expanded or compact`, bad.length === 0, bad.slice(0, 4).join(" | "));
      await s.quit();
    }
  }

  // Malformed glyph via SHELLF_TOKENS_PATH: active slot 1 falls back to digits and logs why once; tokens stay ok.
  {
    const badGlyphPath = join(OUT, "tokens-badglyph.json");
    const tk = JSON.parse(readFileSync(join(REPO, "presentation/ui/tokens.json"), "utf8"));
    tk.glyphs[0] = "#####/#####";
    writeFileSync(badGlyphPath, JSON.stringify(tk));
    const g = new Shell("ui-badglyph", UICFG({ appearance: { scheme: "light" } }),
      { HYPRLAND_INSTANCE_SIGNATURE: undefined, SHELLF_TOKENS_PATH: badGlyphPath });
    const gr = await g.until((d) => d.tokens?.ok && !d.tokens?.fallback && regionsOf(d).length > 0, 8000);
    await sleep(700);
    const lines = g.logText.split("\n").filter((l) => /glyph for workspace 1 is malformed/.test(l));
    check("ui: malformed glyph -> tokens stay ok, slot 1 logs once, no other warnings",
      gr.ms !== null && lines.length === 1 && g.badLogLines([/glyph for workspace 1 is malformed/]).length === 0,
      JSON.stringify({ tokens: gr.d?.tokens, lines: lines.length, bad: g.badLogLines([]).slice(0, 3) }));
    await g.quit();
  }

  // Unparseable SHELLF_TOKENS_PATH -> falls back to built-in DEFAULT_TOKENS and still renders cleanly.
  {
    const brokenPath = join(OUT, "tokens-broken.json");
    writeFileSync(brokenPath, "{not valid json");
    const b = new Shell("ui-broken-tokens", UICFG({ appearance: { scheme: "light" } }),
      { HYPRLAND_INSTANCE_SIGNATURE: undefined, SHELLF_TOKENS_PATH: brokenPath });
    const br = await b.until((d) => d.tokens?.ok && d.tokens?.fallback === true && regionsOf(d).length > 0, 8000);
    check("ui: broken tokens.json -> falls back to built-in DEFAULT_TOKENS with notice",
      br.ms !== null && (br.d.tokens.notices ?? []).length > 0,
      JSON.stringify(br.d?.tokens ?? {}));
    await b.quit();
  }

  // Dynamic patterns enabled via SHELLF_TOKENS_PATH (dots, corners, stripes, plusCorners).
  {
    const patPath = join(OUT, "tokens-patterns.json");
    const tk = JSON.parse(readFileSync(join(REPO, "presentation/ui/tokens.json"), "utf8"));
    tk.decor = Object.assign({}, tk.decor, {
      barPattern: "dots",
      platePattern: "checker",
      clockPattern: "corners",
      workspacePattern: "stripes",
      dockPattern: "plusCorners",
    });
    writeFileSync(patPath, JSON.stringify(tk));
    const p = new Shell("ui-patterns", UICFG({ appearance: { scheme: "light" } }),
      { HYPRLAND_INSTANCE_SIGNATURE: undefined, SHELLF_TOKENS_PATH: patPath });
    const pr = await p.until((d) => d.tokens?.ok && !d.tokens?.fallback && regionsOf(d).length > 0 && d.volume.state === "ok", 8000);
    await sleep(500);
    const img = shot("ui-patterns-left", "HEADLESS-1");
    savePng(img, 0, TOKENS.bar.expanded, join(OUT, "ui-patterns-left.png"));
    const bad = p.badLogLines([]);
    check("ui: tokens decor patterns (dots/corners/stripes/checker/plusCorners) render cleanly with no warnings",
      pr.ms !== null && bad.length === 0, JSON.stringify({ ms: pr.ms, bad: bad.slice(0, 3) }));
    await p.quit();
  }
}

export async function uiExpand() {
  const PW = TOKENS.bar.panelWidth, pad = TOKENS.space.panel.pad;
  const shadowBorder = Math.max(TOKENS.shadow.contact.blur + Math.abs(TOKENS.shadow.contact.y), TOKENS.shadow.ambient.blur + Math.abs(TOKENS.shadow.ambient.y));
  const mods = ["clock", "workspace", "notifications", "storage", "layout", "config", "battery", "network", "bluetooth", "power"];
  const levels = [];
  const cfg = (edge, scheme, extra = {}) => UICFG(Object.assign({ bar: { edge }, appearance: { scheme } }, extra));
  const openOne = async (s, m) => {
    ipc(s, "popover", m, "HEADLESS-1");
    return s.until((d) => popInfo(d).component === m && popInfo(d).phase === "open" && (!popInfo(d).overlay || popInfo(d).content === 1), 4000);
  };
  const closeOne = async (s, m, T) => {
    ipc(s, "popover", m, "HEADLESS-1");
    return s.until((d) => popInfo(d).phase === undefined && d.bar.thickness === T, 4000);
  };
  const powerOn = [];
  for (const edge of ["left", "right"]) {
    const s = new Shell(`uix-${edge}`, cfg(edge, "light"), { HYPRLAND_INSTANCE_SIGNATURE: undefined });
    let r = await s.until((d) => d.tokens?.ok && regionsOf(d).length > 0 && d.volume.state === "ok"
      && d.battery.state !== "loading" && d.wallpaper.state === "unavailable" && d.layout.state !== "loading" && d.tray.state !== "loading", 15000);
    if (!check(`ui expand ${edge}: ready`, r.ms !== null, JSON.stringify(r.d?.tokens ?? {}).slice(0, 200))) { await s.quit(); continue; }
    for (const compact of [false, true]) {
      if (compact) await (ipc(s, "bar", "compact"), s.until((d) => d.bar.compact === true, 3000));
      const T = compact ? TOKENS.bar.compact : TOKENS.bar.expanded;
      const bad = [];
      const runMods = (edge === "left" && !compact) || (edge === "right" && compact) ? mods : ["clock", "battery", "power"];
      for (const m of runMods) {
        const beforeRegs = regionsOf(s.dump());
        const before = beforeRegs.find((x) => x.name === m);
        const o = await openOne(s, m);
        const pi = popInfo(o.d);
        await sleep(150);
        const info = s.dump().regions.find((x) => x.output === "HEADLESS-1");
        const sysTile = (info.tiles ?? []).find((t) => t.type === "system");
        const lift = TOKENS.motion.lift;
        const barPad = compact ? TOKENS.space.barPad.compact : TOKENS.space.barPad.expanded;
        const fx = pi.from ? Math.round(pi.from.x) : 0;
        const wantX = edge === "left" ? fx + lift[0] : pi.barWidth - fx - PW - lift[0];
        const batReg = info.regions.find((x) => x.name === "battery");
        const noBatClip = m !== "volume" || !batReg || Math.round(pi.panel.y) >= Math.round(batReg.y + batReg.height);
        const noTopOverlap = m !== "battery" || info.regions.filter((x) => x.y < before.y && !["battery", "volume", "microphone", "brightness", "network", "bluetooth"].includes(x.name) && !x.hidden && x.height > 0).every((x) => Math.round(x.y + x.height) <= Math.round(pi.panel.y));
        const hidden = before && before.hidden;
        const okOpen = o.ms !== null && pi.mode === "inBar" && Math.round(pi.panel.width) === PW && !pi.notice
          && (hidden || fx === barPad) && Math.round(pi.panel.x) === wantX && Math.round(pi.panel.y) === Math.round(pi.target.y + lift[1])
          && noBatClip && noTopOverlap && pi.shadow.ready && pi.shadow.visible && pi.shadow.border === shadowBorder
          && pi.panel.y >= 0 && pi.panel.y + pi.panel.height <= 720;
        if (m === "power") powerOn.push({ T, y: pi.panel.y, bottom: pi.panel.y + pi.panel.height, height: pi.panel.height });
        const okLevel = !levels.includes(m) || (pi.bodyFocus === true && Math.abs(pi.body.y - (pi.panel.y + pad)) <= 1 && sysTile && sysTile.width === T);
        const reg = regionsOf(s.dump()).find((x) => x.name === m);
        const f = pi.from, tg = pi.target;
        const okForm = pi.overlay === true && pi.content === 1 && pi.row === 0 && reg && reg.opacity === 0
          && (hidden || (f && f.width < T && f.x > 0 && f.y >= before.y && f.y + f.height <= before.y + before.height + 0.5
            && (Math.abs(tg.y - before.y) <= 1 || Math.abs((tg.y + tg.height) - (before.y + before.height)) <= 1 || tg.y <= TOKENS.space.barPad.expanded + 1 || tg.y + tg.height >= 720 - TOKENS.space.barPad.expanded - 1)));
        const c = await closeOne(s, m, T);
        const afterRegs = regionsOf(s.dump());
        const back = afterRegs.find((x) => x.name === m);
        const restored = m !== "battery" || JSON.stringify(afterRegs.map((x) => [x.name, Math.round(x.y)])) === JSON.stringify(beforeRegs.map((x) => [x.name, Math.round(x.y)]));
        if (!(okOpen && okLevel && okForm && c.ms !== null && back && back.opacity === 1 && restored)) {
          bad.push(`${m}: ${JSON.stringify({ okOpen, okLevel, okForm, noBatClip, noTopOverlap, restored, fx, barPad, from: f, target: tg, before, row: pi.row, content: pi.content, regOpacity: reg?.opacity, backOpacity: back?.opacity, open: o.ms, mode: pi.mode, panel: pi.panel, shadow: pi.shadow, closed: c.ms })}`);
        }
      }
      check(`ui expand ${edge} ${T}: every module transforms in place to ${PW} px with shadow and restores to ${T}; dock frame stays ${T} wide`,
        bad.length === 0, bad.slice(0, 3).join(" | "));
    }
    check(`ui expand ${edge}: level rows (volume, microphone, brightness) refuse expanded panel`,
      ["volume", "microphone", "brightness"].every((m) => ipc(s, "popover", m, "HEADLESS-1") === "refused"));
    const badLog = s.badLogLines([]);
    check(`ui expand ${edge}: no warnings while opening and closing every module`, badLog.length === 0, badLog.slice(0, 3).join(" | "));
    await s.quit();
  }

  check("ui power menu expanded: entirely on the output at both widths and edges (top >= 0, bottom <= 720)",
    powerOn.length === 4 && powerOn.every((p) => p.y >= 0 && p.bottom <= 720), JSON.stringify(powerOn));

  // appearance.motion none: the hand-over is instant both ways.
  {
    const n = new Shell("uix-none", cfg("left", "light", { appearance: { scheme: "light", motion: "none" } }),
      { HYPRLAND_INSTANCE_SIGNATURE: undefined });
    await n.until((d) => d.tokens?.ok && d.volume.state === "ok", 8000);
    ipc(n, "popover", "battery", "HEADLESS-1");
    const a = await n.until((d) => popInfo(d).phase === "open", 3000);
    const at = popInfo(a.d ?? {});
    ipc(n, "popover", "battery", "HEADLESS-1");
    const b = await n.until((d) => popInfo(d).phase === undefined, 3000);
    const bat = regionsOf(b.d ?? {}).find((x) => x.name === "battery");
    check("ui, motion none: open -> collapsed view gone and content shown at once; closed -> back",
      a.ms !== null && at.row === 0 && at.content === 1 && at.progress === 1 && b.ms !== null && bat?.opacity === 1,
      JSON.stringify({ row: at.row, content: at.content, progress: at.progress, back: bat?.opacity }));
    await n.quit();
  }

  // Inline dock controls & power confirm/Esc
  const s = new Shell("uix-keys", cfg("left", "light"), { HYPRLAND_INSTANCE_SIGNATURE: undefined });
  const vp = virtualPointer();
  try {
    await waitFor(() => /ready/.test(vp.out), 5000);
    let r = await s.until((d) => d.tokens?.ok && d.volume.state === "ok" && d.brightness.state === "ok", 8000);
    inv(s, "volume", "set", { percent: 40 });
    await s.until((d) => d.volume.label === "40%", 4000);
    await sleep(300);

    const regOf = (n) => regionsOf(s.dump()).find((x) => x.name === n);
    const vReg = regOf("volume"), bReg = regOf("brightness"), batReg = regOf("battery");

    await vp.wheel(Math.round(vReg.x + vReg.width / 2), Math.round(vReg.y + vReg.height / 2), 1);
    r = await s.until((d) => d.volume.detail.percent === 45, 3000);
    check("ui inline volume (96 px): wheel up steps directly without expanding", r.ms !== null && popInfo(r.d).phase === undefined, JSON.stringify(r.d?.volume));

    await vp.click(Math.round(vReg.x + vReg.width / 2), Math.round(vReg.y + vReg.height / 2), "left");
    r = await s.until((d) => d.volume.detail.muted === true, 3000);
    await vp.click(Math.round(vReg.x + vReg.width / 2), Math.round(vReg.y + vReg.height / 2), "left");
    const rUnmute = await s.until((d) => d.volume.detail.muted === false, 3000);
    check("ui inline volume: left click toggles mute", r.ms !== null && rUnmute.ms !== null);

    await vp.click(Math.round(vReg.x + vReg.width / 2), Math.round(vReg.y + vReg.height / 2), "right");
    const mixerSeen = await waitFor(() => /^pavucontrol-qt/m.test(stubText(s, "calls.log")), 3000);
    check("ui inline volume: right click launches pavucontrol-qt", mixerSeen !== null, stubText(s, "calls.log"));

    const bBefore = s.dump().brightness.detail.percent;
    await vp.wheel(Math.round(bReg.x + bReg.width / 2), Math.round(bReg.y + bReg.height / 2), 1);
    r = await s.until((d) => d.brightness.detail.percent === bBefore + 5, 3000);
    await vp.click(Math.round(bReg.x + bReg.width / 2), Math.round(bReg.y + bReg.height / 2), "left");
    await sleep(250);
    check("ui inline brightness (96 px): wheel adjusts, click does nothing",
      r.ms !== null && popInfo(s.dump()).phase === undefined, JSON.stringify(r.d?.brightness));

    // A hovered level row grows and shifts its neighbours, so park the pointer off the bar and
    // wait for the layout to settle before aiming at a row measured earlier.
    const park = async (name, want) => {
      await vp.move(640, 300);
      return s.until((d) => { const x = regionsOf(d).find((q) => q.name === name); return x && want(x); }, 3000);
    };
    await park("battery", (x) => Math.abs(x.y - batReg.y) < 2);
    await vp.click(Math.round(batReg.x + batReg.width / 2), Math.round(batReg.y + batReg.height / 2), "left");
    r = await s.until((d) => popInfo(d).component === "battery" && popInfo(d).phase === "open", 3000);
    check("ui battery: left click still opens expanded panel", r.ms !== null);
    key("Escape");
    await s.until((d) => popInfo(d).phase === undefined, 3000);

    // Grimoire v2: hovering or wheeling a level row (volume) grows it inline along the bar
    // (vertical bar: to space.row.verticalExpandedHeight) with the 15-tick gauge; it settles
    // back when the pointer leaves, and after motion.peek.holdMs once the wheel stops.
    ipc(s, "bar", "compact");
    await s.until((d) => d.bar.compact === true && d.bar.thickness === TOKENS.bar.compact, 3000);
    await park("volume", (x) => x.height < TOKENS.space.row.verticalExpandedHeight / 2);
    await sleep(TOKENS.motion.peek.ms + 300);
    const vc = regOf("volume");
    const volLen = (d) => regionsOf(d).find((x) => x.name === "volume")?.height ?? 0;
    const grown = (d) => volLen(d) >= TOKENS.space.row.verticalExpandedHeight - 1;
    const settled = (d) => Math.abs(volLen(d) - vc.height) < 1;
    await vp.wheel(Math.round(vc.x + vc.width / 2), Math.round(vc.y + vc.height / 2), 1);
    r = await s.until((d) => d.volume.detail.percent === 50 && grown(d), 3000);
    check("ui volume: wheel grows the row inline along the bar and updates level", r.ms !== null, JSON.stringify(regOf("volume")));
    await vp.move(300, Math.round(vc.y + vc.height / 2));
    r = await s.until(settled, 3000);
    check("ui volume: moving pointer away settles the row back", r.ms !== null, JSON.stringify(regOf("volume")));

    await vp.wheel(Math.round(vc.x + vc.width / 2), Math.round(vc.y + vc.height / 2), -1);
    r = await s.until((d) => d.volume.detail.percent === 45 && grown(d), 3000);
    await vp.move(300, Math.round(vc.y + vc.height / 2));
    const rTimeout = await s.until(settled, TOKENS.motion.peek.holdMs + 2000);
    check("ui volume: inline gauge settles after scroll ends", r.ms !== null && rTimeout.ms !== null, JSON.stringify(regOf("volume")));

    // Expanded workspace tile grid: dummy window on workspace 2 so activate(2) is enabled in Sway.
    const dummyDir = join(OUT, "dummy-ws-ui");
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
      check("ui expanded workspace: tile grid receives focus, Right + Enter switches workspace and closes",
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
    check("ui power: reboot asks to confirm, focus on cancel first", r.ms !== null, JSON.stringify({ pending: r.d?.power.detail.pending, focus: popInfo(r.d ?? {}).focus }));
    key("Escape");
    r = await s.until((d) => popInfo(d).phase === undefined && d.power.detail.pending === "", 3000);
    check("ui power: Esc closes and cancels the pending confirm", r.ms !== null, JSON.stringify(r.d?.power.detail));
    await s.quit();
  } finally {
    vp.kill();
    if (s.proc.exitCode === null && s.proc.signalCode === null) await s.quit();
  }

  // Content checks (slotNames, notifications, storage) across light & dark
  fake("add sdb stick PHOTOS");
  fake("add sdd luks");
  {
    const names = ["web", "code", "", "mail"];
    const v = new Shell("uix-content", cfg("left", "light", { workspaces: { count: 6, names } }), { HYPRLAND_INSTANCE_SIGNATURE: undefined, SHELLF_NOTIFICATIONS: "on" });
    await v.until((d) => d.tokens?.ok && d.volume.state === "ok" && ws(d, "HEADLESS-1")?.state === "ok" && d.notifications.state !== "off" && d.notifications.state !== "loading", 8000);
    sh("notify-send", ["-a", "mail", "Build finished", "stage-1-ui: all checks passed"]);
    sh("notify-send", ["-u", "critical", "-a", "power", "Battery low", "Plug in soon"]);
    for (const scheme of ["light", "dark"]) {
      if (scheme === "dark") {
        v.writeConfig(cfg("left", "dark", { workspaces: { count: 6, names } }));
        await v.until((d) => d.tokens?.scheme === "dark", 3000);
      }
      const nv = await v.until((d) => (d.notifications.detail.items ?? []).length >= 2 && (d.storage.detail.volumes ?? []).length >= 2, 5000);
      check(`ui ${scheme}: workspace slotNames, notifications and storage populated`,
        nv.ms !== null && JSON.stringify(ws(nv.d, "HEADLESS-1")?.detail.slotNames) === JSON.stringify(["web", "code", "", "mail", "", ""]),
        JSON.stringify({ slots: ws(nv.d, "HEADLESS-1")?.detail.slotNames, items: nv.d?.notifications.detail.items?.length, vols: nv.d?.storage.detail.volumes?.length }));
      for (const m of (process.env.SHOTS === "1" ? mods : ["workspace"])) {
        const o = await openOne(v, m);
        await sleep(350);
        const pi = popInfo(o.d);
        if (pi.panel) {
          const shotImg = shot(`ui-open-${scheme}-${m}`, "HEADLESS-1");
          const y0 = Math.max(0, Math.round(pi.panel.y) - 24), h = Math.round(pi.panel.height) + 48;
          savePngRect(shotImg, 0, y0, PW + 24, h, join(OUT, `ui-open-${scheme}-${m}.png`));
        }
        await closeOne(v, m, TOKENS.bar.expanded);
      }
    }
    const badLog = v.badLogLines([]);
    check("ui expand content (light & dark): no warnings", badLog.length === 0, badLog.slice(0, 3).join(" | "));
    await v.quit();
  }
  fake("remove sdb");
  fake("remove sdd");
}

export async function uiSurfaces() {
  let nobody = false;
  try { nobody = sh("getent", ["passwd", "65534"]).length > 0; } catch { /* none */ }
  const pam = nobody && existsSync("/run/polkit/agent-helper.socket");
  const bus = sh("dbus-daemon", ["--session", "--fork", "--print-address=1", "--print-pid=1"]).trim().split("\n");
  state.privateSystemBus = bus[0];
  const busPid = Number(bus[1]);
  const evFile = join(OUT, "ui-surfaces-polkit.log");
  writeFileSync(evFile, "");
  const mock = spawn("python3", [join(REPO, "tests/headless/polkit-authority.py"), evFile],
    { stdio: ["pipe", "ignore", "pipe"], env: Object.assign({}, process.env, { DBUS_SYSTEM_BUS_ADDRESS: state.privateSystemBus }) });
  await waitFor(() => jsonLines(evFile).some((e) => e.ev === "started"), 3000);
  const fx = lockFixture();
  fake("add sdd luks");
  try {
    const cfg = UICFG({ appearance: { scheme: "light" }, deadlines: { serviceReadyMs: 3000, processMs: 3000 }, polkit: { enabled: true, timeoutMs: 60000 } });
    const s = new Shell("ui-surfaces", cfg, {
      HYPRLAND_INSTANCE_SIGNATURE: undefined, SHELLF_NOTIFICATIONS: "on", DBUS_SYSTEM_BUS_ADDRESS: state.privateSystemBus,
      SHELLF_LOCK_PAM_DIR: fx.pam, SHELLF_LOCK_PAM_SERVICE: "shellf-test", SHELLF_FAILLOCK_DIR: fx.tally,
      SHELLF_FAILLOCK_CONF: fx.conf, SHELLF_RUNTIME_DIR: fx.run,
    });
    let r = await s.until((d) => d.tokens?.ok && !d.tokens?.fallback && regionsOf(d).length > 0 && d.polkit.state === "idle"
      && d.notifications.state === "ok" && d.storage.detail.count >= 1 && d.lock.state === "unlocked", 10000);
    check("ui surfaces: starts cleanly", r.ms !== null, JSON.stringify({ tokens: r.d?.tokens }));

    const nc = notifyClient("ui-surf");
    const nid = await nc.notify({ tag: "bs1", app: "mail", summary: "Hello ui", body: "card body", timeout: 0 });
    r = await s.until((d) => d.notifications.detail.popups.includes(nid) && d.windows.notificationPopups.shown, 3000);
    check("ui surfaces: notification card shown with NotificationCard.qml",
      r.ms !== null && r.d.windows.notificationPopups.view === "NotificationCard.qml");
    inv(s, "notifications", "dismiss", { id: nid });
    nc.stop();

    check("ui surfaces: cheatsheet opens via IPC", ipc(s, "cheatsheet") === "open" && s.dump().cheatsheet?.open === true);
    key("Escape");
    r = await s.until((d) => d.cheatsheet?.open === false, 3000);
    check("ui surfaces: Esc closes cheatsheet", r.ms !== null);
    // Grimoire v2: the Codex (SUPER+,) and the invoke flash (rofi's invoke.sh).
    check("ui surfaces: codex opens on a named chapter via IPC",
      ipc(s, "codex", "familiars") === "open" && s.dump().codex?.open === true && s.dump().codex?.chapter === "familiars",
      JSON.stringify(s.dump().codex));
    key("Down");
    r = await s.until((d) => d.codex?.chapter === "resonance", 3000);
    check("ui surfaces: Down turns to the next codex chapter", r.ms !== null, JSON.stringify(s.dump().codex));
    key("Escape");
    r = await s.until((d) => d.codex?.open === false, 3000);
    check("ui surfaces: Esc closes the codex", r.ms !== null);
    check("ui surfaces: invokeFlash answers ok and leaves no warnings", ipc(s, "invokeFlash") === "ok");
    check("ui surfaces: theme IPC toggles light <-> dark", ipc(s, "theme", "toggle") === "dark" && ipc(s, "theme", "toggle") === "light");

    inv(s, "storage", "unlock", { key: "sdd1" });
    r = await s.until((d) => d.windows.storageUnlock.open && d.windows.storageUnlock.view === "Dialog.qml", 3000);
    check("ui surfaces: storage unlock dialog opens with Dialog.qml", r.ms !== null);
    key("Escape");
    await s.until((d) => !d.storage.detail.unlock, 3000);

    mock.stdin.write("begin bs1 65534 org.shellf.test.bs Shellf auth\n");
    r = await s.until((d) => (pam ? ["prompt", "retry"].includes(d.polkit.state) : d.polkit.state !== "idle") && d.windows.polkit.open, 6000);
    check("ui surfaces: polkit dialog opens with Dialog.qml", r.ms !== null && r.d.windows.polkit.view === "Dialog.qml");
    inv(s, "polkit", "cancel");
    await s.until((d) => d.polkit.state === "idle", 4000);

    ipc(s, "lock");
    r = await s.until((d) => d.lock.state === "locked" && d.lockView.view === "Lock.qml", 4000);
    await sleep(300);
    sh("wtype", ["-s", "250", "test-pass", "-k", "Return"]);
    const u = await s.until((d) => d.lock.state === "unlocked" && !d.lockView.locked, 5000);
    check("ui surfaces: lock screen locks with Lock.qml and unlocks", r.ms !== null && u.ms !== null);

    const bad = s.badLogLines([/UPower/, /Network will not work/, /Ignoring unexpected wl_keyboard\.leave/]);
    check("ui surfaces: no unexpected warnings", bad.length === 0, bad.slice(0, 3).join(" | "));
    await s.quit();
  } finally {
    fake("remove sdd");
    mock.kill();
    try { process.kill(busPid); } catch { /* gone */ }
    state.privateSystemBus = null;
  }
}

export async function uiDefault() {
  const s = new Shell("ui-default", {}, { HYPRLAND_INSTANCE_SIGNATURE: undefined });
  let r = await s.until((d) => d.tokens?.ok && !d.tokens?.fallback && regionsOf(d).length > 0 && d.volume.state === "ok", 8000);
  const wantGround = [0, 0, 0]   // transparent bar ground;
  await sleep(600);
  const dec = r.d.regions.find((x) => x.output === "HEADLESS-1").tiles.find((t) => t.decor);
  const ground = shot("ui-default", "HEADLESS-1").px(20, Math.round(dec.y + dec.height / 3));
  check("default (no config): light scheme, expanded thickness, tokens loaded with no fallback",
    r.d?.tokens.scheme === "light" && r.d.bar.thickness === TOKENS.bar.expanded && near(ground, wantGround, 10),
    JSON.stringify({ tokens: r.d?.tokens, thickness: r.d?.bar.thickness, ground, wantGround }));
  const bad0 = s.badLogLines([]);
  check("default (no config): no warnings at all", bad0.length === 0, bad0.slice(0, 3).join(" | "));
  await s.quit();

  // Externalized session config (notifications, storage, polkit all disabled): settle at "off", hide cleanly.
  const ext = new Shell("ui-externalized",
    { notifications: { enabled: false }, storage: { enabled: false }, polkit: { enabled: false }, deadlines: { serviceReadyMs: 1500, processMs: 3000 } },
    { HYPRLAND_INSTANCE_SIGNATURE: undefined });
  r = await ext.until((d) => d.tokens?.ok && regionsOf(d).length > 0 && d.volume.state === "ok"
    && d.notifications.state === "off" && d.storage.state === "off" && d.polkit.state === "off", 8000);
  await sleep(300);
  const extDump = ext.dump();
  const regExt = (n) => regionsOf(extDump).find((x) => x.name === n);
  const badExt = ext.badLogLines([]);
  check("externalized session config (notifications/storage/polkit off): all settle off, hide on bar, no warnings",
    r.ms !== null && regExt("notifications")?.hidden === true && regExt("storage")?.hidden === true && regExt("polkit")?.hidden === true && badExt.length === 0,
    JSON.stringify({ ms: r.ms, n: extDump.notifications.state, nh: regExt("notifications")?.hidden, st: extDump.storage.state, sth: regExt("storage")?.hidden, p: extDump.polkit.state, ph: regExt("polkit")?.hidden, warn: badExt.slice(0, 3) }));
  await ext.quit();
}

export async function uiTray() {
  const calls = join(OUT, "sni-calls-ui.log");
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
    for (const compact of [false, true]) {
      const T = compact ? TOKENS.bar.compact : TOKENS.bar.expanded;
      const s = new Shell(`ui-tray-${T}`, { bar: { edge: "left", compact } }, { HYPRLAND_INSTANCE_SIGNATURE: undefined });
      let r = await s.until((d) => d.tokens?.ok && d.tray.detail.items.length === 9 && regionsOf(d).some((x) => x.name === "tray"), 12000);
      await sleep(800);
      const tr = regionsOf(s.dump()).find((x) => x.name === "tray");
      const one = reds(shot(`ui-tray-${T}-collapsed`, "HEADLESS-1"), tr);
      ipc(s, "popover", "tray", "HEADLESS-1");
      r = await s.until((d) => popInfo(d).component === "tray" && popInfo(d).phase === "open" && popInfo(d).content === 1, 4000);
      await sleep(400);
      const pi = popInfo(s.dump());
      const open = shot(`ui-tray-${T}-open`, "HEADLESS-1");
      const inPanel = reds(open, pi.panel);
      check(`ui tray ${T}: collapsed fits the bar (${tr.height} px tall, ${T} wide) and shows the preview`,
        tr.width <= T && tr.height < 120 && one > 0, JSON.stringify({ tr, one }));
      check(`ui tray ${T}: click expands in place (inBar, from its plate) and shows all 9 icons`,
        r.ms !== null && pi.mode === "inBar" && pi.from?.y !== undefined && Math.abs(pi.from.y - tr.y) <= 2 && inPanel > one * 2,
        JSON.stringify({ mode: pi.mode, from: pi.from, tr: { y: tr.y }, inPanel, one, panel: pi.panel }));
      const before = (readFileSync(calls, "utf8").match(/^Activate /gm) ?? []).length;
      const vp = virtualPointer();
      try {
        await vp.click(Math.round(pi.body.x + 14), Math.round(pi.body.y + 14));
        const ms = await waitFor(() => (readFileSync(calls, "utf8").match(/^Activate /gm) ?? []).length > before, 3000);
        const after = popInfo(s.dump());
        shot(`ui-tray-${T}-clicked`, "HEADLESS-1");
        check(`ui tray ${T}: click on an icon in the expanded tray activates that item`, ms !== null,
          JSON.stringify({ phase: after.phase, comp: after.component, at: [Math.round(pi.body.x + 14), Math.round(pi.body.y + 14)], body: pi.body }));
      } finally { vp.kill(); }
      ipc(s, "popover", "tray", "HEADLESS-1");
      await s.until((d) => popInfo(d).phase === undefined, 3000);
      const bad = s.badLogLines([]);
      check(`ui tray ${T}: no warnings`, bad.length === 0, bad.slice(0, 3).join(" | "));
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
  // The stowed theme files live in the dotfiles repo since the split (shellf's parent when
  // it is the submodule, or $SHELLF_DOTFILES).
  const DOT = [process.env.SHELLF_DOTFILES, join(REPO, "..")].find((d) => d && existsSync(join(d, "stow")));
  if (!DOT) { check("ui theme persist: skipped (dotfiles repo not found; set SHELLF_DOTFILES)", true); return; }
  for (const tool of ["qt6ct", "swaylock", "rofi", "waybar", "mango", "hypr"]) {
    cpSync(join(DOT, "stow", tool, ".config", tool), join(cfgDir, tool), { recursive: true });
  }
  writeFileSync(join(fakeBin, "gsettings"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  writeFileSync(join(fakeBin, "systemctl"), `#!/bin/sh\necho "$*" >> "${join(dir, "sys.log")}"\nexit 0\n`, { mode: 0o755 });
  writeFileSync(cfgPath, JSON.stringify({ appearance: { scheme: "light" }, deadlines: { serviceReadyMs: 1500, processMs: 3000 } }));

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
    let r = await t1.until((d) => d.tokens?.ok && d.theme?.detail?.scheme === "light", 8000);
    const ans = r.ms !== null ? t1.call("theme", "toggle") : "not-ready";
    r = await t1.until((d) => d.theme?.detail?.scheme === "dark" && d.tokens?.scheme === "dark" && existsSync(join(stateDir, "theme.json"))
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
    const r = await t2.until((d) => d.tokens?.ok && d.theme?.detail?.scheme === "dark" && d.tokens?.scheme === "dark", 8000);
    const ex = await t2.quit();
    const bad = t2.badLogs();
    check("themePersist: persisted theme.json dark overrides appearance.scheme light across restart",
      r.ms !== null && ex?.code === 0 && bad.length === 0,
      JSON.stringify({ ready: r.ms !== null, scheme: r.d?.theme?.detail?.scheme, ex, warn: bad.slice(0, 3) }));
  } finally {
    try { t2.proc.kill("SIGKILL"); } catch { /* gone */ }
  }
}

export async function uiTiles() {
  const customTiles = [
    "clock",
    { type: "decor", text: "BRT/CRG-02", pattern: "plusCorners", fill: "ground", weight: 2 },
    { type: "clock", fill: "alt", pattern: "stripes" },
    { type: "decor", weight: 1 },
    { type: "system", items: ["battery", "volume"] },
    "power",
    "theme",
  ];
  const cfg = UICFG({ bar: { edge: "left", thickness: 96, tiles: customTiles }, appearance: { scheme: "light" } });
  const s = new Shell("ui-tiles", cfg, { HYPRLAND_INSTANCE_SIGNATURE: undefined });
  const vp = virtualPointer();
  try {
    await waitFor(() => /ready/.test(vp.out), 5000);
    let r = await s.until((d) => d.tokens?.ok && regionsOf(d).length > 0 && d.volume.state === "ok" && d.battery.state !== "loading", 8000);
    if (!check("uiTiles: starts cleanly with custom bar.tiles", r.ms !== null, JSON.stringify(r.d?.tokens))) { await s.quit(); return; }
    await sleep(600);

    const info0 = s.dump().regions.find((x) => x.output === "HEADLESS-1");
    const t0 = info0.tiles;
    const regNames = info0.regions.map((x) => x.name);
    check("uiTiles: renders 7 tiles with duplicate clock, 2 weighted decor tiles, subset system, and split power/theme",
      t0.length === 7
      && t0[0].view === "Clock.qml" && t0[1].view === "Decor.qml" && t0[2].view === "Clock.qml"
      && t0[3].view === "Decor.qml" && t0[4].view === "SystemTile.qml"
      && t0[5].view === "Power.qml" && t0[6].view === "Theme.qml"
      && t0[1].height > t0[3].height * 1.5
      && regNames.includes("battery") && regNames.includes("volume")
      && !regNames.includes("microphone") && !regNames.includes("bluetooth"),
      JSON.stringify({ tiles: t0.map((x) => [x.id, x.view, Math.round(x.y), Math.round(x.height)]), regNames }));

    const img = shot("ui-custom-tiles-left", "HEADLESS-1");
    savePng(img, 0, TOKENS.bar.expanded, join(OUT, "ui-custom-tiles-left.png"));

    // Standalone theme tile click toggles light <-> dark
    await vp.click(Math.round(t0[6].x + t0[6].width / 2), Math.round(t0[6].y + t0[6].height / 2));
    r = await s.until((d) => d.tokens?.scheme === "dark", 3000);
    await vp.click(Math.round(t0[6].x + t0[6].width / 2), Math.round(t0[6].y + t0[6].height / 2));
    const rLight = await s.until((d) => d.tokens?.scheme === "light", 3000);
    check("uiTiles: clicking standalone theme tile toggles light <-> dark", r.ms !== null && rLight.ms !== null);

    // Click second clock tile (t2) between the two decor tiles: decor absorbs expansion, outer non-decor stay put.
    await vp.click(Math.round(t0[2].x + t0[2].width / 2), Math.round(t0[2].y + t0[2].height / 2));
    r = await s.until((d) => popInfo(d).component === "clock" && popInfo(d).phase === "open", 4000);
    await sleep(200);
    const infoExp = s.dump().regions.find((x) => x.output === "HEADLESS-1");
    const tExp = infoExp.tiles;
    check("uiTiles: expanding duplicate tile between two decor tiles collapses decor while keeping outer non-decor stationary",
      r.ms !== null && (tExp[1].height < t0[1].height || tExp[3].height < t0[3].height)
      && Math.abs(tExp[0].y - t0[0].y) <= 1 && Math.abs(tExp[4].y - t0[4].y) <= 1 && Math.abs(tExp[6].y - t0[6].y) <= 1,
      JSON.stringify({ before: t0.map((x) => [x.id, Math.round(x.y), Math.round(x.height)]), after: tExp.map((x) => [x.id, Math.round(x.y), Math.round(x.height)]) }));

    key("Escape");
    await s.until((d) => popInfo(d).phase === undefined, 3000);
    await sleep(300);

    // Expand battery inside custom 2-item system tile: decor absorbs upward growth, power/theme stay put.
    const bat0 = info0.regions.find((x) => x.name === "battery");
    await vp.click(Math.round(bat0.x + bat0.width / 2), Math.round(bat0.y + bat0.height / 2));
    r = await s.until((d) => popInfo(d).component === "battery" && popInfo(d).phase === "open", 4000);
    await sleep(200);
    const infoBat = s.dump().regions.find((x) => x.output === "HEADLESS-1");
    const tBat = infoBat.tiles;
    check("uiTiles: expanding battery inside custom system tile collapses decor above and keeps power/theme anchored",
      r.ms !== null && tBat[4].height > t0[4].height && (tBat[1].height + tBat[3].height) < (t0[1].height + t0[3].height)
      && Math.abs(tBat[5].y - t0[5].y) <= 1 && Math.abs(tBat[6].y - t0[6].y) <= 1,
      JSON.stringify({ before: t0.map((x) => [x.id, Math.round(x.y), Math.round(x.height)]), after: tBat.map((x) => [x.id, Math.round(x.y), Math.round(x.height)]) }));

    key("Escape");
    await s.until((d) => popInfo(d).phase === undefined, 3000);

    // Live bar.tiles config reload
    s.writeConfig(UICFG({ bar: { edge: "left", thickness: 96, tiles: ["workspaces", "decor", "power"] }, appearance: { scheme: "light" } }));
    r = await s.until((d) => (d.regions.find((x) => x.output === "HEADLESS-1")?.tiles ?? []).length === 3, 5000);
    const tRel = r.d?.regions.find((x) => x.output === "HEADLESS-1")?.tiles ?? [];
    check("uiTiles: live bar.tiles reload updates bar to 3 configured tiles cleanly",
      r.ms !== null && tRel.length === 3 && tRel[0].view === "Workspace.qml" && tRel[1].view === "Decor.qml" && tRel[2].view === "Power.qml",
      JSON.stringify(tRel));

    const bad = s.badLogLines([/Ignoring unexpected wl_keyboard\.leave/]);
    check("uiTiles: no warnings", bad.length === 0, bad.slice(0, 4).join(" | "));
    await s.quit();
  } finally {
    vp.kill();
    if (s.proc.exitCode === null && s.proc.signalCode === null) await s.quit();
  }
}

export async function uiHorizontal() {
  for (const edge of ["top", "bottom"]) {
    const s = new Shell(`ui-h-${edge}`, UICFG({ bar: { edge, thickness: 0 }, appearance: { scheme: "light" } }),
      { HYPRLAND_INSTANCE_SIGNATURE: undefined });
    try {
      let r = await s.until((d) => d.tokens?.ok && !d.tokens?.fallback && regionsOf(d).length > 0 && d.volume.state === "ok", 8000);
      if (!check(`uiHorizontal ${edge}: started with auto thickness ${TOKENS.bar.horizontal}`,
        r.ms !== null && r.d.bar.thickness === TOKENS.bar.horizontal, JSON.stringify(r.d?.bar))) { await s.quit(); continue; }
      await geometry(s, edge, TOKENS.bar.horizontal, `h-${edge}-expanded`);
      const imgExp = shot(`ui-${edge}-${TOKENS.bar.horizontal}`, "HEADLESS-1");
      savePngRect(imgExp, 0, edge === "top" ? 0 : imgExp.h - TOKENS.bar.horizontal, imgExp.w, TOKENS.bar.horizontal,
        join(OUT, `ui-${edge}-${TOKENS.bar.horizontal}.png`));

      if (edge === "top") {
        // Compact horizontal bar
        ipc(s, "bar", "compact");
        r = await s.until((d) => d.bar.compact === true && d.bar.thickness === TOKENS.bar.horizontalCompact, 3000);
        check(`uiHorizontal top: compact thickness ${TOKENS.bar.horizontalCompact}`,
          r.ms !== null && r.d.bar.thickness === TOKENS.bar.horizontalCompact, JSON.stringify(r.d?.bar));
        await geometry(s, "top", TOKENS.bar.horizontalCompact, "h-top-compact");
        const imgCmp = shot(`ui-top-${TOKENS.bar.horizontalCompact}`, "HEADLESS-1");
        savePngRect(imgCmp, 0, 0, imgCmp.w, TOKENS.bar.horizontalCompact, join(OUT, `ui-top-${TOKENS.bar.horizontalCompact}.png`));

        // Back to expanded and test opening workspace popover downward + horizontal decor collapse
        ipc(s, "bar", "expand");
        await s.until((d) => d.bar.compact === false && d.bar.thickness === TOKENS.bar.horizontal, 3000);
        await sleep(300);
        const before = s.dump().regions.find((x) => x.output === "HEADLESS-1").tiles;
        const clk0 = before.find((t) => t.type === "clock");
        const pow0 = before.find((t) => t.type === "power");
        const dec0 = before.find((t) => t.decor);

        ipc(s, "popover", "workspace", "HEADLESS-1");
        r = await s.until((d) => popInfo(d).component === "workspace" && popInfo(d).phase === "open", 4000);
        await sleep(200);
        const pop = popInfo(s.dump());
        const after = s.dump().regions.find((x) => x.output === "HEADLESS-1").tiles;
        const clk1 = after.find((t) => t.id === clk0.id);
        const pow1 = after.find((t) => t.id === pow0.id);
        const dec1 = after.find((t) => t.id === dec0.id);
        check("uiHorizontal top: workspace popover expands horizontally, collapses decor, keeps siblings stationary",
          r.ms !== null && pop.panel?.width >= 200 && pop.panel?.height > TOKENS.bar.horizontal
          && dec1.width < dec0.width && Math.abs(clk1.x - clk0.x) <= 1 && Math.abs(pow1.x - pow0.x) <= 1,
          JSON.stringify({ pop: pop.panel, dec: [dec0.width, dec1.width], clk: [clk0.x, clk1.x], pow: [pow0.x, pow1.x] }));

        const openImg = shot("ui-top-open-workspace", "HEADLESS-1");
        savePngRect(openImg, 0, 0, openImg.w, Math.min(openImg.h, 320), join(OUT, "ui-top-open-workspace.png"));
        ipc(s, "popover", "workspace", "HEADLESS-1");
        await s.until((d) => popInfo(d).phase === undefined, 3000);
      }

      const bad = s.badLogLines([]);
      check(`uiHorizontal ${edge}: no warnings`, bad.length === 0, bad.slice(0, 4).join(" | "));
      await s.quit();
    } finally {
      if (s.proc.exitCode === null && s.proc.signalCode === null) await s.quit();
    }
  }

  // A crowded bar: the inline gauge pushes its neighbours like an opened tile (decor first, then
  // they move) and never condenses them; muting leaves only the code.
  {
    const CROWD = ["clock", "clock", "clock", "clock", "clock", "battery", "network", "decor"];   // clocks can condense
    const s = new Shell("ui-h-push", UICFG({ bar: { edge: "bottom", thickness: 0, tiles: [...CROWD, { type: "system", items: ["volume", "microphone", "bluetooth"] }, "power"] },
      appearance: { scheme: "light" } }), { HYPRLAND_INSTANCE_SIGNATURE: undefined });
    const vp = virtualPointer();
    try {
      await waitFor(() => /ready/.test(vp.out), 5000);
      await s.until((d) => d.tokens?.ok && regionsOf(d).length > 0 && d.volume.state === "ok", 8000);
      await sleep(800);
      const tilesOf = () => s.dump().regions.find((x) => x.output === "HEADLESS-1").tiles;
      const vol = () => regionsOf(s.dump()).find((x) => x.name === "volume");
      const t0 = tilesOf(), v0 = vol();
      const room = t0.find((t) => t.decor).width;
      await vp.move(Math.round(v0.x + v0.width / 2), 720 - Math.round(TOKENS.bar.horizontal / 2));
      const r = await s.until((d) => (regionsOf(d).find((x) => x.name === "volume")?.width ?? 0) >= TOKENS.space.row.horizontalExpandedWidth - 1, 3000);
      const t1 = tilesOf();
      const others = t0.filter((t) => !t.decor && t.type !== "system");
      const moved = others.map((t) => { const n = t1.find((x) => x.id === t.id); return { type: t.type, w: [Math.round(t.width), Math.round(n.width)], dx: Math.round(n.x - t.x) }; });
      check("uiHorizontal push: a hovered level row keeps every neighbour's length; they move once decor is used up",
        r.ms !== null && TOKENS.space.row.horizontalExpandedWidth - v0.width > room
        && moved.every((m) => m.w[0] === m.w[1]) && moved.some((m) => m.dx < 0) && s.dump().bar.compact === false,
        JSON.stringify({ room: Math.round(room), vol: Math.round(v0.width), moved }));
      await vp.move(640, 300);
      const back = await s.until((d) => Math.abs((regionsOf(d).find((x) => x.name === "volume")?.width ?? 0) - v0.width) < 1, 3000);
      await sleep(200);
      check("uiHorizontal push: everything returns when the pointer leaves", back.ms !== null
        && tilesOf().every((t) => Math.abs(t.x - t0.find((q) => q.id === t.id).x) <= 1));
      inv(s, "volume", "toggleMute");
      const m = await s.until((d) => d.volume.detail.muted === true && (regionsOf(d).find((x) => x.name === "volume")?.width ?? 999) < v0.width - 10, 3000);
      check("uiHorizontal push: a muted row is only as wide as its code", m.ms !== null, JSON.stringify({ before: v0.width, muted: vol()?.width }));
      const bad = s.badLogLines([/Ignoring unexpected wl_keyboard\.leave/]);
      check("uiHorizontal push: no warnings", bad.length === 0, bad.slice(0, 4).join(" | "));
      await s.quit();
    } finally {
      vp.kill();
      if (s.proc.exitCode === null && s.proc.signalCode === null) await s.quit();
    }
  }

  // The inline gauge moves in whole pixels (peek slowed so several dumps land mid-growth): the
  // rows on the far side of the growth hold still while a gauge opens, hands over and closes.
  {
    const slowPath = join(OUT, "tokens-slowpeek.json");
    const tk = JSON.parse(readFileSync(join(REPO, "presentation/ui/tokens.json"), "utf8"));
    tk.motion.peek.ms = 1500;
    writeFileSync(slowPath, JSON.stringify(tk));
    const s = new Shell("ui-h-steady", UICFG({ bar: { edge: "bottom", thickness: 0, tiles: ["clock", "decor", { type: "system", items: ["volume", "microphone", "bluetooth", "network"] }, "theme", "power"] },
      appearance: { scheme: "light" } }), { HYPRLAND_INSTANCE_SIGNATURE: undefined, SHELLF_TOKENS_PATH: slowPath });
    const vp = virtualPointer();
    try {
      await waitFor(() => /ready/.test(vp.out), 5000);
      await s.until((d) => d.tokens?.ok && regionsOf(d).length > 0 && d.volume.state === "ok" && d.network.state !== "loading", 12000);
      await sleep(800);
      const y = 720 - Math.round(TOKENS.bar.horizontal / 2);
      const row = (d, n) => regionsOf(d).find((x) => x.name === n);
      const sys = (d) => d.regions.find((x) => x.output === "HEADLESS-1").tiles.find((t) => t.type === "system");
      const samples = [];
      const sample = async (ms) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { samples.push(s.dump()); await sleep(15); } };
      const centre = (n) => { const r = row(s.dump(), n); return Math.round(r.x + r.width / 2); };
      await vp.move(centre("volume"), y);
      await sample(1700);
      await vp.move(centre("microphone"), y);
      await sample(1700);
      await vp.move(640, 300);
      await sample(1700);
      const spread = (f) => { const v = samples.map(f); return Math.max(...v) - Math.min(...v); };
      const last = ["bluetooth", "network"].filter((n) => !row(samples[0], n).hidden);
      const widths = new Set(samples.map((d) => row(d, "volume").width));
      const got = { samples: samples.length, widths: widths.size, rightEdge: spread((d) => sys(d).x + sys(d).width),
        rows: last.map((n) => [n, spread((d) => row(d, n).x)]), whole: samples.every((d) => Number.isInteger(sys(d).x) && Number.isInteger(sys(d).width)) };
      check("uiHorizontal steady: rows past the growing gauge don't move by a fraction of a pixel",
        last.length > 0 && widths.size > 5 && got.rightEdge < 0.01 && got.rows.every(([, d]) => d < 0.01) && got.whole, JSON.stringify(got));
      const bad = s.badLogLines([/Ignoring unexpected wl_keyboard\.leave/]);
      check("uiHorizontal steady: no warnings", bad.length === 0, bad.slice(0, 4).join(" | "));
      await s.quit();
    } finally {
      vp.kill();
      if (s.proc.exitCode === null && s.proc.signalCode === null) await s.quit();
    }
  }

  // Custom horizontal tiles + horizontal SystemTile expansion + live edge switching (left -> top -> bottom -> left)
  const customH = [
    "clock",
    { type: "decor", text: "BRT/CRG-02", pattern: "plusCorners", fill: "ground", weight: 1 },
    "workspaces",
    { type: "decor", weight: 1 },
    { type: "system", items: ["battery", "volume", "network"] },
    "power",
    "theme",
  ];
  const shSwitch = new Shell("ui-h-custom", UICFG({ bar: { edge: "top", thickness: 0, tiles: customH }, appearance: { scheme: "light" } }),
    { HYPRLAND_INSTANCE_SIGNATURE: undefined });
  const vp = virtualPointer();
  try {
    await waitFor(() => /ready/.test(vp.out), 5000);
    let r = await shSwitch.until((d) => d.tokens?.ok && regionsOf(d).length > 0 && d.volume.state === "ok" && d.battery.state !== "loading", 8000);
    await sleep(500);
    const info0 = shSwitch.dump().regions.find((x) => x.output === "HEADLESS-1");
    const bat0 = info0.regions.find((x) => x.name === "battery");
    const sys0 = info0.tiles.find((x) => x.type === "system");
    const pow0 = info0.tiles.find((x) => x.type === "power");
    check("uiHorizontal custom: renders horizontal clock, decor text, workspaces, system, power, theme",
      Boolean(r.ms !== null && bat0 && sys0 && pow0 && bat0.x >= sys0.x && sys0.width > sys0.height),
      JSON.stringify({ bat0, sys0 }));

    const custImg = shot("ui-top-custom-tiles", "HEADLESS-1");
    savePngRect(custImg, 0, 0, custImg.w, TOKENS.bar.horizontal, join(OUT, "ui-top-custom-tiles.png"));

    await vp.click(Math.round(bat0.x + bat0.width / 2), Math.round(bat0.y + bat0.height / 2));
    r = await shSwitch.until((d) => popInfo(d).component === "battery" && popInfo(d).phase === "open", 4000);
    await sleep(200);
    const infoExp = shSwitch.dump().regions.find((x) => x.output === "HEADLESS-1");
    const sys1 = infoExp.tiles.find((x) => x.type === "system");
    const pow1 = infoExp.tiles.find((x) => x.type === "power");
    check("uiHorizontal custom: expanding battery inside horizontal SystemTile widens system and keeps power anchored",
      r.ms !== null && sys1.width > sys0.width && Math.abs(pow1.x - pow0.x) <= 1,
      JSON.stringify({ sys: [sys0.x, sys0.width, sys1.x, sys1.width], pow: [pow0.x, pow1.x] }));

    key("Escape");
    await shSwitch.until((d) => popInfo(d).phase === undefined, 3000);

    // Live edge cycling: top -> bottom -> left -> top
    shSwitch.writeConfig(UICFG({ bar: { edge: "bottom", thickness: 0, tiles: customH }, appearance: { scheme: "light" } }));
    await geometry(shSwitch, "bottom", TOKENS.bar.horizontal, "switch-bottom");
    shSwitch.writeConfig(UICFG({ bar: { edge: "left", thickness: 0, tiles: customH }, appearance: { scheme: "light" } }));
    await geometry(shSwitch, "left", TOKENS.bar.expanded, "switch-left");
    shSwitch.writeConfig(UICFG({ bar: { edge: "top", thickness: 0, tiles: customH }, appearance: { scheme: "light" } }));
    await geometry(shSwitch, "top", TOKENS.bar.horizontal, "switch-top");

    const bad = shSwitch.badLogLines([/Ignoring unexpected wl_keyboard\.leave/]);
    check("uiHorizontal live edge switch: no warnings", bad.length === 0, bad.slice(0, 4).join(" | "));
    await shSwitch.quit();
  } finally {
    vp.kill();
    if (shSwitch.proc.exitCode === null && shSwitch.proc.signalCode === null) await shSwitch.quit();
  }
}
