// Headless suite: services.mjs
import { spawn } from "node:child_process";
import { writeFileSync, readFileSync, mkdirSync, existsSync, readdirSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { state, REPO, OUT, log, sleep, sh, swaymsg, QS, check, Shell, ws, shot, waitFor, ipc, inv, key, stubText, TOKENS, rgb, near, count, light, jsonLines, clickRecorder, virtualPointer, fake, fakeEv, descendants, cmdline, popInfo, regionsOf } from "../lib/harness.mjs";

export async function notifications() {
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
  if (!state.skin) {
    const card = count(img, T, T + TOKENS.popover.cardWidth + 20, (px) => near(px, rgb(TOKENS.colors.popover)));
    check("notifications: popup drawn beside the bar (plain)", card > 5000, `${card} px`);
  } else {
    const w = n.dump().windows.notificationPopups;
    check("notifications: the popup is the skin's card view", w.view === state.skin && w.layout?.cards.length >= 1, JSON.stringify(w).slice(0, 300));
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
  const stripBefore = state.skin ? 0 : cardStrip(shot("notifications-before-history", "HEADLESS-1"));
  const shownBefore = n.dump().windows.notificationPopups.shown;
  ans = ipc(n, "popover", "notifications", "");
  r = await n.until((x) => open(x) === "notifications", 2000);
  await sleep(500);
  img = shot("notifications-history", "HEADLESS-1");
  check("history: opens over IPC (the SUPER+N bind)", ans === "open" && r.ms !== null, ans);
  const shownDuring = n.dump().windows.notificationPopups.shown;
  if (!state.skin) {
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

export async function notificationsProbe() {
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

export async function polkit() {
  // A request's PAM conversation runs in the host's polkit-agent-helper-1 (socket-activated
  // here), for uid 65534 (nobody): never the owner's account, whose failed-login counter a
  // cancelled or wrong attempt would raise. Without a helper or `nobody`, the PAM checks skip.
  let nobody = false;
  try { nobody = sh("getent", ["passwd", "65534"]).length > 0; } catch { /* none */ }
  const helper = existsSync("/run/polkit/agent-helper.socket");
  const pam = nobody && helper;
  if (!pam) log(`     polkit: PAM checks skipped (helper socket ${helper}, nobody ${nobody})`);

  const bus = sh("dbus-daemon", ["--session", "--fork", "--print-address=1", "--print-pid=1"]).trim().split("\n");
  state.privateSystemBus = bus[0];
  const busPid = Number(bus[1]);
  const evFile = join(OUT, "polkit-authority.log");
  writeFileSync(evFile, "");
  const mock = spawn("python3", [join(REPO, "tests/headless/polkit-authority.py"), evFile],
    { stdio: ["pipe", "ignore", "pipe"], env: Object.assign({}, process.env, { DBUS_SYSTEM_BUS_ADDRESS: state.privateSystemBus }) });
  const ev = () => jsonLines(evFile);
  const tell = (cmd) => mock.stdin.write(cmd + "\n");
  const reply = (cookie) => ev().find((e) => e.ev === "reply" && e.method === "BeginAuthentication" && e.cookie === cookie);
  await waitFor(() => ev().some((e) => e.ev === "started"), 3000);

  // polkit.enabled is false by default (an external agent is the default); on here.
  const cfg = { bar: { edge: "left", thickness: 56 }, deadlines: { serviceReadyMs: 3000, processMs: 3000 }, polkit: { enabled: true, timeoutMs: 60000 } };
  const p = new Shell("polkit", cfg, { HYPRLAND_INSTANCE_SIGNATURE: undefined, DBUS_SYSTEM_BUS_ADDRESS: state.privateSystemBus });
  let r = await p.until((d) => d.polkit.state === "idle", 8000);
  const reg = ev().find((e) => e.ev === "register");
  check("polkit: the agent registers (state idle)", r.ms !== null && reg?.path === "/org/quickshell/PolkitAgent" && reg?.subject === "unix-session",
    `${r.d?.polkit.state} ${JSON.stringify(reg)}`);
  if (r.ms === null) { await p.quit(); mock.kill(); try { process.kill(busPid); } catch { /* gone */ } state.privateSystemBus = null; return; }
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
  if (!state.skin) {
    const dlg = count(img, 400, 880, (px) => near(px, rgb(TOKENS.colors.popover)));
    check("polkit: the dialog is drawn (plain, centred)", dlg > 20000, `${dlg} px`);
  } else {
    const w = p.dump().windows.polkit;
    check("polkit: the dialog is the skin's view", w.open && w.view === state.skin && w.reason === "", JSON.stringify(w));
  }
  if (pam) {
    sh("wtype", ["-s", "300", "wrong-pass-xyz"]);
    key("Return");
    r = await p.until((d) => d.polkit.state === "retry", 10000);
    check("polkit: a wrong password (typed, Enter) → retry, failures 1", r.ms !== null && r.d.polkit.detail.failures === 1,
      `${r.d?.polkit.state} ${r.d?.polkit.detail.failures} info "${r.d?.polkit.detail.info}"`);
    await sleep(500);
    img = shot("polkit-retry", "HEADLESS-1");
    if (!state.skin) {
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
  if (state.skin === "secret-escape" && pam) await waitFor(() => /LEAK typed /.test(p.logText), 4000);
  if (state.skin === "secret-escape" && pam) check("polkit secrecy: the view logged what its API reaches while a password was typed (none of it holds it)",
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
  state.privateSystemBus = null;
}

export async function notificationsSaved() {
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

export async function taskbar() {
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
    const tokens = JSON.parse(readFileSync(join(REPO, "skins/brut/tokens.json"), "utf8"));
    const pad = tokens.space.barPad.expanded;
    const inset = tokens.border.plate;
    const stripH = tokens.space.strip.height;
    const tPad = tokens.space.taskbar.pad;
    const tGap = tokens.space.taskbar.gap;
    const cols = tokens.space.taskbar.columns.expanded;
    const cell = tokens.space.taskbar.cell.expanded;
    const cellX = (reg, i) => Math.round(reg.x + pad + inset + tPad + (i % cols) * (cell + tGap) + cell / 2);
    const cellY = (reg, i) => Math.round(reg.y + inset + stripH + tPad + Math.floor(i / cols) * (cell + tGap) + cell / 2);
    vp = virtualPointer();
    await waitFor(() => /ready/.test(vp.out), 5000);
    let r = await s.until((d) => d.skin.active === "brut" && d.taskbar.state === "empty" && regionsOf(d).some((x) => x.name === "taskbar"), 8000);
    const r0 = regionsOf(r.d ?? {}).find((x) => x.name === "taskbar");
    check("taskbar: starts empty and hidden on brut bar", r.ms !== null && r0?.hidden === true && r0?.mode === "skin",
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
      await vp.click(cellX(r1, idx), cellY(r1, idx));
    }
    r = inactive ? await s.until((d) => d.taskbar.detail.items.find((i) => i.key === inactive.key)?.activated === true, 4000) : { ms: null };
    check("taskbar: click on bar item activates inactive window", r.ms !== null, JSON.stringify(r.d?.taskbar.detail.items));
    check("taskbar: unknown key is refused", inv(s, "taskbar", "activate", { key: "nope#1" }) === "refused");

    const cardW = tokens.space.taskbar.cardWidth;
    const cardGap = tokens.space.taskbar.panelGap;

    // Click the strip to open expanded panel, then click an inactive window card horizontally to activate & close.
    const rExp = regionsOf(s.dump()).find((x) => x.name === "taskbar");
    if (rExp) await vp.click(Math.round(rExp.x + rExp.width / 2), Math.round(rExp.y + inset + stripH / 2));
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
      await vp.click(cellX(rAfterExtra, bIdx), cellY(rAfterExtra, bIdx), "middle");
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

export async function storage() {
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
  if (state.skin === "secret-escape") await waitFor(() => /LEAK typed /.test(st.logText), 4000);
  if (state.skin === "secret-escape") check("storage secrecy: the view logged what its API reaches while a passphrase was typed (none of it holds it)",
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
