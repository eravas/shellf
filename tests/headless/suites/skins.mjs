// Headless suite: skins.mjs
import { spawn } from "node:child_process";
import { writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { direction as transitionDirection } from "../../../presentation/common/transitions.mjs";
import { state, REPO, OUT, log, sleep, sh, swaymsg, STUBS, STUBS_HANDOFF, check, Shell, ws, usableRect, shot, geometry, waitFor, ipc, inv, key, near, count, jsonLines, clickRecorder, fake, SKINCFG, regionsOf, notifyClient } from "../lib/harness.mjs";

const SS_BG = [0x1d, 0x2b, 0x3a];
const PLAIN_ORDER = "clock,notifications,taskbar,workspace,layout,volume,microphone,brightness,battery,network,bluetooth,storage,power,tray,polkit,config,wallpaper";

export async function skinFallbacks() {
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

export async function skinSceneStub() {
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

export async function windowsSkinned() {
  let nobody = false;
  try { nobody = sh("getent", ["passwd", "65534"]).length > 0; } catch { /* none */ }
  const pam = nobody && existsSync("/run/polkit/agent-helper.socket");
  const bus = sh("dbus-daemon", ["--session", "--fork", "--print-address=1", "--print-pid=1"]).trim().split("\n");
  state.privateSystemBus = bus[0];
  const busPid = Number(bus[1]);
  const evFile = join(OUT, "secret-escape-polkit.log");
  writeFileSync(evFile, "");
  const mock = spawn("python3", [join(REPO, "tests/headless/polkit-authority.py"), evFile],
    { stdio: ["pipe", "ignore", "pipe"], env: Object.assign({}, process.env, { DBUS_SYSTEM_BUS_ADDRESS: state.privateSystemBus }) });
  await waitFor(() => jsonLines(evFile).some((e) => e.ev === "started"), 3000);
  fake("add sdd luks");
  try {
    const cfg = SKINCFG("secret-escape", { deadlines: { serviceReadyMs: 3000, processMs: 3000 }, polkit: { enabled: true, timeoutMs: 60000 } });
    const s = new Shell("secret-escape", cfg, { HYPRLAND_INSTANCE_SIGNATURE: undefined, DBUS_SYSTEM_BUS_ADDRESS: state.privateSystemBus });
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
    state.privateSystemBus = null;
  }
}

export async function windowsFallback() {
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

export async function windowsCompare() {
  const BASE = process.env.BASE;
  if (!BASE || !existsSync(join(BASE, "shell.qml"))) { check("compare: BASE names a checkout", false, String(BASE)); return; }
  const shots = {};
  const lenv = { PATH: `${STUBS}:${STUBS_HANDOFF}:${process.env.PATH}` };
  // polkit: the stand-in authority on a private system bus, as in polkit().
  const bus = sh("dbus-daemon", ["--session", "--fork", "--print-address=1", "--print-pid=1"]).trim().split("\n");
  state.privateSystemBus = bus[0];
  const evFile = join(OUT, "cmp-polkit-authority.log");
  writeFileSync(evFile, "");
  const mock = spawn("python3", [join(REPO, "tests/headless/polkit-authority.py"), evFile],
    { stdio: ["pipe", "ignore", "pipe"], env: Object.assign({}, process.env, { DBUS_SYSTEM_BUS_ADDRESS: state.privateSystemBus }) });
  await waitFor(() => jsonLines(evFile).some((e) => e.ev === "started"), 3000);
  let cookie = 0;
  fake("add sdd luks");
  for (const look of ["debug", "plain"]) for (const [tree, repo] of [["base", BASE], ["new", process.env.NEW || REPO]]) {
    const mode = look === "plain" ? "skin" : "debug";
    const cfg = { bar: { edge: "left", thickness: 56 }, deadlines: { serviceReadyMs: 3000, processMs: 3000 }, presentation: { default: mode },
      polkit: { enabled: true, timeoutMs: 60000 }, notifications: { timeoutMs: 60000, popupsMax: 3 } };
    const s = new Shell(`wcmp-${look}-${tree}`, cfg, Object.assign({ HYPRLAND_INSTANCE_SIGNATURE: undefined, SHELLF_NOTIFICATIONS: "on",
      DBUS_SYSTEM_BUS_ADDRESS: state.privateSystemBus }, lenv), join(OUT, `wcmp-${look}.config.json`), repo);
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
  state.privateSystemBus = null;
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
