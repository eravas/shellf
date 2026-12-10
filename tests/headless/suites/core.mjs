// Headless suite: core.mjs
import { spawn, execFileSync, spawnSync } from "node:child_process";
import { writeFileSync, readFileSync, mkdirSync, existsSync, symlinkSync, rmSync } from "node:fs";
import { join } from "node:path";
import { state, REPO, OUT, log, sleep, sh, swaymsg, QS, STUBS, STUBS_HANDOFF, check, Shell, ws, shot, geometry, waitFor, redInBar, ipc, inv, key, stubText, focusedWs, TOKENS, rgb, near, count, light, fake, popInfo, UICFG, jsonLines, virtualPointer } from "../lib/harness.mjs";

export async function main() {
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
  // Stage 9: // comments are allowed (the commented example config); /* */ ones are not.
  s.writeConfig('{ /* comment */ "bar": { "edge": "left" } }');
  await sleep(300);
  r = await s.until((d) => d.config.state === "error" && /parse error/.test(d.config.detail.error), 3000);
  check("config: a /* */ comment is a parse error; the last good config stays", r.ms !== null && r.d.edge === "right", r.d?.config.detail.error);
  s.writeConfig('{ // a comment\n "bar": { "edge": "right", "thickness": 40 } // and another\n}');
  r = await s.until((d) => d.config.state === "ok" && d.edge === "right", 3000);
  check("config: // comments are accepted (no error, values applied)", r.ms !== null, r.d?.config.detail.error);
  s.writeConfig({ bar: { edge: "right", thickness: 40 } });
  r = await s.until((d) => d.config.state === "ok", 3000);
  check("config: valid JSON clears the error", r.ms !== null);
  s.writeConfig({ bar: { edge: "center", thickness: 40 } }, { atomic: true });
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

  // Clock: live minute-boundary check runs when CLOCK_LIVE=1 or opportunistically when within
  // 10 s of :00 (clocktick.mjs hold/DST/step logic is deterministically tested in clocktick.test.mjs).
  const toBoundary = 60000 - (Date.now() % 60000);
  if (process.env.QUICK !== "1" && (process.env.CLOCK_LIVE === "1" || toBoundary <= 10000)) {
    log(`     waiting ${Math.round(toBoundary / 1000)} s for a minute boundary`);
    const changes = [];
    let prev = s.dump().clock.label;
    const end = Date.now() + toBoundary + 3000;
    while (Date.now() < end) {
      const c = s.dump().clock.label;
      if (c !== prev) { changes.push({ at: new Date(), label: c }); prev = c; }
      await sleep(100);
    }
    const late = (t) => { const m = t.getTime() % 60000; return m > 30000 ? m - 60000 : m; };
    const lateMs = changes.length === 1 ? late(changes[0].at) : null;
    const ok = lateMs !== null && lateMs >= 0 && lateMs < 1500;
    const said = changes.map((c) => `${c.label} at ${c.at.toISOString()} (${late(c.at)} ms)`).join(", ") || "no change";
    check("clock: one change across the minute boundary, never early, under 1.5 s after :00", ok, said);
    if (ok && lateMs > 500) log(`WARN clock: the change came ${lateMs} ms after :00 (over 500 ms; a loaded machine?)`);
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

  // ---- 4. Missing config file (absent + defaults) and config created while running, in an
  // existing directory and in a new one.
  for (const [tag, dir] of [["create-config", join(OUT, "cfg-existing-dir")], ["create-config-dir", join(OUT, "cfg-new-dir", "shellf")]]) {
    mkdirSync(tag === "create-config" ? dir : join(dir, ".."), { recursive: true });
    const c = new Shell(tag, null, { HYPRLAND_INSTANCE_SIGNATURE: undefined }, join(dir, "config.json"));
    r = await c.until((d) => d.config.state === "absent", 10000);
    check(`${tag}: missing file → starts absent with defaults`, r.ms !== null && r.d?.edge === "left", r.d?.config.state);
    mkdirSync(dir, { recursive: true });
    c.writeConfig({ bar: { edge: "right", thickness: 40 } });
    r = await c.until((d) => d.config.state === "ok" && d.edge === "right", 3000);
    check(`${tag}: picks up a config created while running`, r.ms !== null,
      r.ms !== null ? `${r.ms} ms` : `still ${r.d?.config.state}, edge ${r.d?.edge}`);
    if (r.ms !== null && tag === "create-config") await geometry(c, "right", 40, tag);
    await c.quit();
  }
}

export async function tray() {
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

  // The 13x13 tray icon is drawn in the bar.
  await sleep(300);
  const red = redInBar(shot("tray-icon", "HEADLESS-1"), 56);
  check("tray: icon pixels inside the bar", red >= 100, `${red} red pixels`);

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

export async function controls() {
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
  check("volume: pavucontrol-qt found → openMixer enabled", v.actions.find((a) => a.id === "openMixer")?.enabled === true);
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
  check("volume: openMixer launches pavucontrol-qt (stub)", ans === "ok" && await waitFor(() => /^pavucontrol-qt/m.test(stubText(c, "calls.log")), 3000) !== null, ans);
  // Every hand-off goes through systemd-run, in its own scope under app.slice (Stage 6).
  check("launch: through systemd-run --scope in app.slice, unit app-shellf-pavucontrol-qt-*",
    /^systemd-run --user --scope --slice=app\.slice --unit=app-shellf-pavucontrol-qt-[0-9a-f]+ --collect --quiet$/m.test(stubText(c, "calls.log")),
    stubText(c, "calls.log").split("\n").filter((l) => l.startsWith("systemd-run")).join(" | "));
  // systemd-run refusing: the error lands in the contract; nothing is launched another way.
  writeFileSync(join(c.stubDir, "systemd-run.fail"), "");
  const before = (stubText(c, "calls.log").match(/^pavucontrol-qt/gm) ?? []).length;
  ans = inv(c, "volume", "openMixer");
  r = await c.until((d) => /test refusal/.test(d.volume.detail.lastError), 4000);
  check("launch: systemd-run refusing → its message in volume's lastError, level notice; no other launch",
    ans === "ok" && r.ms !== null && r.d.volume.level === "notice" && (stubText(c, "calls.log").match(/^pavucontrol-qt/gm) ?? []).length === before,
    r.d?.volume.detail.lastError);
  rmSync(join(c.stubDir, "systemd-run.fail"));
  writeFileSync(join(c.stubDir, "wpctl.fail"), "");
  inv(c, "volume", "step", { delta: 5 });
  r = await c.until((d) => d.volume.state === "error", 3000);
  check("volume: wpctl failing → error with its message, retry offered", r.ms !== null && /failing on purpose/.test(r.d.volume.detail.error)
    && r.d.volume.actions.some((a) => a.id === "retry" && a.enabled), JSON.stringify(r.d?.volume.detail));
  execFileSync("rm", ["-f", join(c.stubDir, "wpctl.fail")]);
  inv(c, "volume", "retry");
  r = await c.until((d) => d.volume.state === "ok", 3000);
  check("volume: retry recovers", r.ms !== null, r.d?.volume.state);
  // Stage 10e: a session variable missing from shellf's environment → a warning once, and a
  // notice on the config contract (state degraded), named.
  const se = new Shell("sessionenv", { bar: { edge: "left", thickness: 56 } }, { HYPRLAND_INSTANCE_SIGNATURE: undefined, XDG_SESSION_TYPE: undefined });
  const ser = await se.until((d) => d.config.state !== "loading", 8000);
  const seNotes = ser.d?.config.detail.notices ?? [];
  // The private test bus has no systemd user manager: the bounded re-reads all fail (5 more,
  // 2 s apart), then the warning comes once.
  await waitFor(() => /shellf session: XDG_SESSION_TYPE is not set/.test(se.logText), 16000);
  check("session env: XDG_SESSION_TYPE unset → config degraded with one 'session' notice naming it, logged once",
    ser.d?.config.state === "degraded" && seNotes.length === 1 && seNotes[0].key === "session" && /^XDG_SESSION_TYPE is not set/.test(seNotes[0].message)
    && (se.logText.match(/shellf session: XDG_SESSION_TYPE is not set/g) ?? []).length === 1, JSON.stringify(ser.d?.config));
  check("session env: the other instances (all set) carry no session notice", !(r.d.config.detail.notices ?? []).some((n) => n.key === "session"));
  await se.quit();
  // Stage 10e: the variable arrived in the user manager after shellf started (a stub busctl
  // answers the manager's Environment; every other call goes to the real busctl): recovered,
  // no notice, logged once.
  const seBin = join(OUT, "sessionenv-bin");
  mkdirSync(seBin, { recursive: true });
  writeFileSync(join(seBin, "busctl"), '#!/bin/sh\ncase "$*" in *"org.freedesktop.systemd1.Manager Environment"*) echo \'as 2 "XDG_SESSION_TYPE=wayland" "PATH=/usr/bin"\'; exit 0 ;; esac\nexec /usr/bin/busctl "$@"\n', { mode: 0o755 });
  const sr = new Shell("sessionenv-recovered", { bar: { edge: "left", thickness: 56 } }, { HYPRLAND_INSTANCE_SIGNATURE: undefined, XDG_SESSION_TYPE: undefined,
    PATH: `${seBin}:${STUBS}:${STUBS_HANDOFF}:${process.env.PATH}` });
  const srr = await sr.until((d) => d.config.state !== "loading" && !(d.config.detail.notices ?? []).some((n) => n.key === "session"), 8000);
  await waitFor(() => /XDG_SESSION_TYPE arrived in the user manager after shellf started/.test(sr.logText), 3000);
  check("session env: found in the user manager after start → recovered (no notice, no warning), logged once",
    srr.ms !== null && (sr.logText.match(/XDG_SESSION_TYPE arrived in the user manager/g) ?? []).length === 1 && !/shellf session: XDG_SESSION_TYPE is not set/.test(sr.logText),
    JSON.stringify(srr.d?.config));
  await sr.quit();

  // Stage 10e: hardware keys through IPC `key`: the action by role/id, whatever the step.
  ans = ipc(c, "key", "volume", "up");
  r = await c.until((d) => d.volume.label === "50%", 3000);
  check("key: `key volume up` → the configured step (+5) → 50%", ans === "ok" && r.ms !== null, `${ans} ${r.d?.volume.label}`);
  ans = ipc(c, "key", "volume", "toggleMute");
  r = await c.until((d) => d.volume.state === "muted", 3000);
  check("key: `key volume toggleMute` → muted", ans === "ok" && r.ms !== null, `${ans} ${r.d?.volume.state}`);
  ipc(c, "key", "volume", "toggleMute");
  await c.until((d) => d.volume.state === "ok", 3000);
  check("key: an unknown component or action → refused", ipc(c, "key", "nope", "up") === "refused" && ipc(c, "key", "volume", "sideways") === "refused");
  // The binds use `shellf ipc call … || fallback`: the wrapper's exit code (0 ok, 1 refused,
  // 2 invalid), against this real instance.
  const wrap = (...args) => spawnSync("sh", [join(REPO, "dist/shellf"), "ipc", "call", "shellf", ...args],
    { encoding: "utf8", timeout: 5000, env: Object.assign({}, process.env, { SHELLF_PID: String(c.proc.pid) }) }).status;
  const codes = [wrap("key", "volume", "up"), wrap("key", "nope", "up"), wrap("nosuchfunction"), wrap("key", "volume")];
  await c.until((d) => d.volume.state === "ok", 2000);
  check("shellf ipc call: exit 0 ok, 1 refused, 2 unknown function, 2 too few arguments", JSON.stringify(codes) === "[0,1,2,2]", JSON.stringify(codes));
  ipc(c, "key", "volume", "down");
  // Power menu: the active skin's power module on the focused output, toggled.
  ans = ipc(c, "powerMenu");
  await sleep(500);
  const closed = ipc(c, "powerMenu");
  check("powerMenu: opens the power module, then closes it (as `popover power`)", ans === "open" && closed === "closed", `${ans} ${closed}`);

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

  // ---- Keyboard: popovers open over IPC and work by keys.
  const open = (d) => d.popovers.find((p) => p.output === "HEADLESS-1")?.open ?? "";
  ipc(c, "popover", "workspace", "HEADLESS-1");
  await c.until((d) => open(d) === "workspace", 2000);
  await sleep(400);
  key("Right");
  await sleep(80);
  key("Return"); // slot 1 is current; Right moves to slot 2
  r = await c.until((d) => ws(d, "HEADLESS-1")?.detail.slot === 2 && open(d) === "", 3000);
  check("keyboard: workspace popover → Right + Return switches and closes", r.ms !== null && focusedWs() === "2", `sway ${focusedWs()}, open ${r.d && open(r.d)}`);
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
    /Ignoring unexpected wl_keyboard\.leave/, /shellf launch: .*test refusal/]);
  check("controls: no unexpected warnings or errors in the log", bad.length === 0, bad.slice(0, 5).join(" | "));
  await c.quit();
  dummy.kill();
}

export async function stage3b() {
  const cfg = { bar: { edge: "left", thickness: 56 }, deadlines: { serviceReadyMs: 1500, processMs: 3000 } };
  const c = new Shell("stage3b", cfg, { HYPRLAND_INSTANCE_SIGNATURE: undefined });
  let r = await c.until((d) => ["network", "bluetooth", "storage", "microphone", "layout"].every((k) => d[k].state !== "loading"), 12000);
  check("3b: all settle", r.ms !== null, r.d ? ["network", "bluetooth", "storage", "microphone", "layout"].map((k) => `${k} ${r.d[k].state}`).join(", ") : "no dump");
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
  ipc(c, "popover", "battery", "HEADLESS-1");
  await sleep(400);
  key("Escape");
  r = await c.until((d) => d.popovers[0].open === "", 2000);
  check("popover: Esc closes (keyboard)", r.ms !== null);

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

  // Storage moved to UDisks2 in Stage 7: its own section, storage(), against the fake.

  // Microphone (wpctl fallback, its own state), launcher, layout.
  const m = c.dump().microphone;
  check("microphone: reads the default source (separate from volume)", m.state === "ok" && m.label === "70%" && m.detail.sink === "Stub Mic", `${m.state} ${m.label} ${m.detail.sink}`);
  const vol0 = c.dump().volume.label;
  inv(c, "microphone", "toggleMute");
  r = await c.until((d) => d.microphone.state === "muted", 3000);
  check("microphone: mute (volume untouched)", r.ms !== null && r.d.volume.label === vol0 && r.d.volume.state === "ok");
  const l = c.dump().layout;
  check("layout: Hyprland/MangoWC-only → unavailable under Sway, says so", l.state === "unavailable" && /Hyprland or MangoWC/.test(l.detail.error), l.detail.error);

  check("3b: no power command reached the system", stubText(c, "power-calls.log") === "");
  const bad = c.badLogLines([/shellf (network|bluetooth): dry run/, /shellf: \w+ \w+: .*(does not take|no action|disabled)/, /Ignoring unexpected wl_keyboard\.leave/]);
  check("3b: no unexpected warnings or errors in the log", bad.length === 0, bad.slice(0, 5).join(" | "));
  await c.quit();

  // MangoWC layout switching via mmsg stub when MANGO_INSTANCE_SIGNATURE is set.
  const mDir = join(OUT, "mango-stub");
  mkdirSync(mDir, { recursive: true });
  const mState = join(mDir, "layout.state");
  const mCalls = join(mDir, "mmsg.log");
  writeFileSync(mState, "DW");
  writeFileSync(mCalls, "");
  writeFileSync(join(mDir, "mmsg"), `#!/bin/sh
echo "$*" >> ${JSON.stringify(mCalls)}
sym=$(cat ${JSON.stringify(mState)} 2>/dev/null || echo DW)
if [ "$1" = "get" ] && [ "$2" = "layouts" ]; then
  echo '{"layouts":[{"symbol":"T","name":"tile"},{"symbol":"S","name":"scroller"},{"symbol":"DW","name":"dwindle"}]}'
elif [ "$1" = "get" ] && [ "$2" = "all-monitors" ]; then
  echo '{"monitors":[{"name":"HEADLESS-1","active":true,"layout_symbol":"'"$sym"'"}]}'
elif [ "$1" = "watch" ] && [ "$2" = "all-monitors" ]; then
  echo '{"monitors":[{"name":"HEADLESS-1","active":true,"layout_symbol":"'"$sym"'"}]}'
  sleep 1
  echo '{"monitors":[{"name":"HEADLESS-1","active":true,"layout_symbol":"S"}]}'
  sleep 30
elif [ "$1" = "dispatch" ]; then
  case "$2" in
    setlayout,scroller) echo S > ${JSON.stringify(mState)} ;;
    setlayout,dwindle) echo DW > ${JSON.stringify(mState)} ;;
  esac
fi
`, { mode: 0o755 });
  const ml = new Shell("mango-layout", cfg, {
    HYPRLAND_INSTANCE_SIGNATURE: undefined,
    MANGO_INSTANCE_SIGNATURE: "stub-mango",
    PATH: `${mDir}:${STUBS}:${STUBS_HANDOFF}:${process.env.PATH}`,
  });
  let mr = await ml.until((d) => d.layout.state === "ok" && d.layout.label === "dwindle" && d.layout.detail.mode === "dwindle", 8000);
  check("layout (MangoWC): reads dwindle via mmsg and watches a live switch to scroll",
    mr.ms !== null && mr.d.layout.detail.backend === "mango" && (await ml.until((d) => d.layout.label === "scroll" && d.layout.detail.mode === "scroll", 4000)).ms !== null,
    JSON.stringify(mr.d?.layout));
  const mAns = inv(ml, "layout", "setLayout", { layout: "dwindle" });
  mr = await ml.until((d) => d.layout.detail?.last?.layout === "dwindle", 3000);
  check("layout (MangoWC): setLayout is dry run (recorded, mmsg dispatch not called)",
    mAns === "ok" && mr.ms !== null && mr.d.layout.detail.last.dryRun === true && !/dispatch/.test(readFileSync(mCalls, "utf8")),
    JSON.stringify(mr.d?.layout.detail));
  await ml.quit();
}

// Joining Wi-Fi networks against a fake NetworkManager on a private bus (nm-fake.py): the one
// place the real connect path runs. Keyboard only, through the astrolabe and the dialog.
export async function wifiJoin() {
  const bus = sh("dbus-daemon", ["--session", "--fork", "--print-address=1", "--print-pid=1"]).trim().split("\n");
  state.nmBus = bus[0];
  const evFile = join(OUT, "nm-fake.log");
  writeFileSync(evFile, "");
  const nm = spawn("python3", [join(REPO, "tests/headless/nm-fake.py"), evFile],
    { stdio: ["pipe", "ignore", "pipe"], env: Object.assign({}, process.env, { DBUS_SYSTEM_BUS_ADDRESS: state.nmBus }) });
  let err = "";
  nm.stderr.on("data", (x) => { err += x; });
  const ev = (k) => jsonLines(evFile).filter((e) => e.ev === k);
  let c = null;
  try {
    if (!check("wifi: fake NetworkManager started", await waitFor(() => ev("started").length > 0, 5000) !== null, err)) return;
    c = new Shell("wifi-join", { bar: { edge: "bottom" }, deadlines: { serviceReadyMs: 3000, processMs: 3000 } },
      { HYPRLAND_INSTANCE_SIGNATURE: undefined, DBUS_SYSTEM_BUS_ADDRESS: state.nmBus });
    let r = await c.until((d) => d.network.label === "Home", 12000);
    check("wifi: connected to Home", r.ms !== null, JSON.stringify(r.d?.network ?? {}).slice(0, 300));
    const pop = (d) => d.popovers.find((p) => p.output === "HEADLESS-1");
    const join_ = (d) => d.network.detail.join;
    const net = (d, n) => d.network.detail.networks.find((x) => x.name === n);
    const open = async () => {
      ipc(c, "popover", "network", "HEADLESS-1");
      const o = await c.until((d) => pop(d)?.phase === "open" && d.network.detail.networks.length === 6, 5000);
      await sleep(300);
      return o;
    };
    const select = async (name) => {
      for (let i = 0; i < 7; i++) {
        key("Tab");
        await sleep(80);
        if (pop(c.dump())?.bodySelected === name) return true;
      }
      return false;
    };

    r = await open();
    check("wifi: the popover starts on the astrolabe with no star selected", pop(r.d)?.bodyFocus === true && pop(r.d)?.bodySelected === "", JSON.stringify(pop(r.d)).slice(0, 300));
    const ids = Object.fromEntries(r.d.network.actions.filter((a) => a.arg?.name).map((a) => [a.arg.name, a.id]));
    check("wifi: each network gets its action", JSON.stringify(Object.entries(ids).sort())
      === JSON.stringify([["Cafe", "join"], ["Corp", "setup"], ["Home", "disconnect"], ["Neighbour", "join"], ["New-WPA3", "join"], ["Stale", "connect"]]), JSON.stringify(ids));
    const seen = [];
    for (let i = 0; i < 6; i++) { key("Tab"); await sleep(80); seen.push(pop(c.dump()).bodySelected); }
    check("wifi: Tab visits every star once", new Set(seen).size === 6 && !seen.includes(""), seen.join(","));
    shot("wifi-star", "HEADLESS-1");
    const shown = (d) => (pop(d)?.bodyLabels ?? []).filter((l) => l.shown).map((l) => l.name);
    check("wifi: a selected star's is the only label shown", JSON.stringify(shown(c.dump())) === JSON.stringify([seen[5]]), shown(c.dump()).join(","));
    // Hover another star's (hidden) label: its name takes over; leaving gives the selected one back.
    const vp = virtualPointer();
    try {
      await waitFor(() => /ready/.test(vp.out), 5000);
      const l = pop(c.dump()).bodyLabels.find((x) => x.name === seen[0]);
      await vp.move(Math.round(l.x + l.width / 2), Math.round(l.y + l.height / 2));
      r = await c.until((d) => shown(d).join() === seen[0], 2000);
      check("wifi: a hovered star's label replaces the selected one's", r.ms !== null, shown(r.d).join(","));
      await vp.move(300, 200);
      r = await c.until((d) => shown(d).join() === seen[5], 2000);
      check("wifi: the selected label comes back when the pointer leaves", r.ms !== null, shown(r.d).join(","));
    } finally { vp.kill(); }
    key("Tab");
    await sleep(80);
    let p = pop(c.dump());
    check("wifi: with no star selected every label shows", p.bodyLabels.length === 6 && p.bodyLabels.every((l) => l.shown));
    check("wifi: Tab after the last star moves on to the buttons", p.bodySelected === "" && p.focus === "toggleWifi", `${p.bodySelected}/${p.focus}`);
    key("Tab"); key("Tab");
    await sleep(80);
    p = pop(c.dump());
    check("wifi: Tab after the last button comes back to the plate", p.focus === "" || p.bodySelected !== "", `${p.bodySelected}/${p.focus}`);
    key("Escape");
    await c.until((d) => !pop(d)?.open, 3000);

    // Cancel before any password: nothing reached NetworkManager.
    await open();
    check("wifi: Tab reaches Neighbour", await select("Neighbour"));
    key("Return");
    r = await c.until((d) => join_(d)?.state === "prompt" && d.windows.networkJoin.open && !pop(d)?.open, 3000);
    check("wifi: Enter on a new network opens the password dialog and closes the popover", r.ms !== null, JSON.stringify(join_(r.d)));
    await sleep(2500);
    check("wifi: the network stays listed while the dialog is open", !!net(c.dump(), "Neighbour"));
    shot("wifi-dialog", "HEADLESS-1");
    key("Escape");
    r = await c.until((d) => !join_(d), 3000);
    check("wifi: Esc cancels; nothing was sent", r.ms !== null && ev("add").length === 0);

    // Too short, wrong, cancelled: the profile the failed try left is forgotten.
    await open();
    await select("Neighbour");
    key("Return");
    await c.until((d) => join_(d)?.state === "prompt", 3000);
    await sleep(400);
    sh("wtype", ["-s", "300", "short", "-k", "Return"]);
    r = await c.until((d) => join_(d)?.state === "retry", 3000);
    check("wifi: a short password is refused here, with the reason", r.ms !== null && /at least 8/.test(join_(r.d).error) && ev("add").length === 0, JSON.stringify(join_(r.d)));
    sh("wtype", ["-s", "300", "wrong-pass-xyz", "-k", "Return"]);
    r = await c.until((d) => join_(d)?.state === "checking", 2000);
    check("wifi: connecting shows as such", r.ms !== null);
    r = await c.until((d) => join_(d)?.state === "retry", 6000);
    check("wifi: a wrong password asks again", r.ms !== null && join_(r.d).error === "wrong password", JSON.stringify(join_(r.d)));
    await sleep(300);
    shot("wifi-retry", "HEADLESS-1");
    key("Escape");
    const gone = await waitFor(() => ev("delete").some((e) => e.ssid === "Neighbour"), 3000);
    check("wifi: cancelling forgets the profile with the wrong password", gone !== null);
    await sleep(500);

    // Wrong, then right.
    await open();
    await select("Neighbour");
    key("Return");
    await c.until((d) => join_(d)?.state === "prompt", 3000);
    await sleep(400);
    sh("wtype", ["-s", "300", "wrong-pass-xyz", "-k", "Return"]);
    await c.until((d) => join_(d)?.state === "retry", 6000);
    await sleep(300);
    sh("wtype", ["-s", "300", "correct horse", "-k", "Return"]);
    r = await c.until((d) => d.network.label === "Neighbour" && !join_(d), 6000);
    check("wifi: the right password connects and closes the dialog", r.ms !== null, JSON.stringify({ l: r.d?.network.label, j: join_(r.d) }));

    // A saved password that no longer works asks for the new one; cancelling keeps the profile.
    const deletes = ev("delete").length;
    inv(c, "network", "connect", { name: "Stale" });
    r = await c.until((d) => join_(d)?.name === "Stale" && join_(d).state === "retry", 6000);
    check("wifi: a known network with a stale password asks for the new one", r.ms !== null, JSON.stringify(join_(r.d)));
    inv(c, "network", "joinSubmit", { name: "Stale", password: "correct horse" });
    r = await c.until((d) => d.network.label === "Stale" && !join_(d), 6000);
    check("wifi: the new password is saved over the old one", r.ms !== null && ev("update").some((e) => e.ssid === "Stale" && e.right) && ev("delete").length === deletes);

    // Open network, from the Codex.
    ipc(c, "codex", "aether");
    r = await c.until((d) => d.codex.open && !!net(d, "Cafe"), 4000);
    check("wifi: the Codex scans, so new networks show there", r.ms !== null);
    await sleep(1200);
    const px = (img) => { let h = 0; for (let y = 80; y < 540; y++) for (let x = 690; x < 1240; x++) { const [a, b, q] = img.px(x, y); h = (h * 31 + a + b * 3 + q * 7) >>> 0; } return h; };
    const a = px(shot("wifi-codex-1", "HEADLESS-1"));
    await sleep(1500);
    check("wifi: the Codex astrolabe turns", a !== px(shot("wifi-codex-2", "HEADLESS-1")));
    for (let i = 0; i < 7 && c.dump().codex.star !== "Cafe"; i++) { key("Tab"); await sleep(80); }
    shot("wifi-codex-star", "HEADLESS-1");
    check("wifi: Tab reaches Cafe in the Codex", c.dump().codex.star === "Cafe", c.dump().codex.star);
    key("Return");
    r = await c.until((d) => d.network.label === "Cafe", 5000);
    check("wifi: Enter joins an open network at once, no dialog", r.ms !== null && !join_(r.d));
    key("Escape");
    r = await c.until((d) => !d.codex.open, 3000);
    check("wifi: Esc still closes the Codex", r.ms !== null);

    const text = JSON.stringify(c.dump()) + c.logText;
    check("wifi: no password in the dump or the log", !text.includes("correct horse") && !text.includes("wrong-pass-xyz"));
    const bad = c.badLogLines([/Ignoring unexpected wl_keyboard\.leave/, /UPower|Bluez|bluez|login1|PowerProfiles|shellf monitor|gdbus|polkit/i]);
    check("wifi: no unexpected warnings", bad.length === 0, bad.slice(0, 5).join(" | "));
    await c.quit();
  } finally {
    if (c && c.proc.exitCode === null && c.proc.signalCode === null) await c.quit();
    nm.kill();
    try { process.kill(Number(bus[1])); } catch { /* gone */ }
    state.nmBus = null;
  }
}

// The Grimoire plates: the Bluetooth volvelle by keyboard on a fake BlueZ (bluez-fake.py, dry run),
// every Codex chapter's plate, the muted strike, and the invoke flash over a given box.
export async function plates() {
  const bus = sh("dbus-daemon", ["--session", "--fork", "--print-address=1", "--print-pid=1"]).trim().split("\n");
  const ready = join(OUT, "bluez-ready");
  rmSync(ready, { force: true });
  const bz = spawn("python3", [join(REPO, "tests/headless/bluez-fake.py"), ready],
    { stdio: ["pipe", "ignore", "pipe"], env: Object.assign({}, process.env, { DBUS_SYSTEM_BUS_ADDRESS: bus[0] }) });
  let err = "";
  bz.stderr.on("data", (x) => { err += x; });
  let c = null;
  try {
    if (!check("plates: fake BlueZ started", await waitFor(() => existsSync(ready), 5000) !== null, err)) return;
    c = new Shell("plates", { bar: { edge: "bottom" }, appearance: { scheme: "dark" }, deadlines: { serviceReadyMs: 3000, processMs: 3000 } },
      { HYPRLAND_INSTANCE_SIGNATURE: undefined, DBUS_SYSTEM_BUS_ADDRESS: bus[0] });
    let r = await c.until((d) => d.bluetooth.state === "connected" && d.bluetooth.detail.devices.length === 5 && d.volume.state === "ok", 12000);
    check("plates: five paired devices, two connected", r.ms !== null && r.d.bluetooth.detail.devices.filter((x) => x.connected).length === 2, JSON.stringify(r.d?.bluetooth.detail ?? {}).slice(0, 200));
    const pop = (d) => d.popovers.find((p) => p.output === "HEADLESS-1");
    const name = (d) => d.bluetooth.detail.devices.find((x) => x.address === pop(d)?.bodySelected)?.name ?? "";
    ipc(c, "popover", "bluetooth", "HEADLESS-1");
    r = await c.until((d) => pop(d)?.phase === "open", 4000);
    await sleep(300);
    check("plates: the Bluetooth popover starts on the volvelle, nothing selected", pop(c.dump()).bodyFocus === true && pop(c.dump()).bodySelected === "");
    key("Return");
    await sleep(200);
    check("plates: Enter before a device is selected does nothing", c.dump().bluetooth.detail.last === null);
    const seen = [];
    for (let i = 0; i < 5; i++) { key("Tab"); await sleep(100); seen.push(name(c.dump())); }
    check("plates: Tab turns through the devices by name", seen.join() === "Corne Choc v4,MX Master 3S,Pixel 9,Sony WH-1000XM5,Tome E-Reader", seen.join());
    key("Return");
    r = await c.until((d) => d.bluetooth.detail.last?.action === "connect", 2000);
    check("plates: Enter connects the selected device (dry run)", r.ms !== null && r.d.bluetooth.detail.last.address === "02:00:00:00:01:03" && r.d.bluetooth.detail.last.dryRun === true, JSON.stringify(r.d?.bluetooth.detail.last));
    key("Tab");
    await sleep(100);
    check("plates: Tab after the last device moves on to the buttons", pop(c.dump()).bodySelected === "" && pop(c.dump()).focus === "togglePower", pop(c.dump()).focus);
    key("Escape");
    await c.until((d) => !pop(d)?.open, 3000);

    for (const ch of ["aether", "familiars", "resonance", "illumination", "binding", "colophon"]) {
      ipc(c, "codex", ch);
      await sleep(500);
      const img = shot(`codex-${ch}`, "HEADLESS-1");
      // The right page has a plate on it (something other than the page's own colour).
      const page = rgb(TOKENS.schemes.dark.color.surface);
      let n = 0;
      for (let y = 90; y < 400; y += 2) for (let x = 680; x < 1240; x += 2) if (!near(img.px(x, y), page, 3)) n++;
      check(`plates: the ${ch} chapter has its plate`, n > 800, `${n}`);
    }
    key("Escape");
    await c.until((d) => !d.codex.open, 3000);

    const sysTile = (d) => d.regions.find((x) => x.output === "HEADLESS-1").regions.find((x) => x.name === "volume");
    const accentIn = (img, b) => { const a = rgb(TOKENS.schemes.dark.color.accent); let n = 0; for (let y = Math.ceil(b.y); y < b.y + b.height; y++) for (let x = Math.ceil(b.x); x < b.x + b.width; x++) if (near(img.px(x, y), a, 12)) n++; return n; };
    const before = accentIn(shot("mute-0", "HEADLESS-1"), sysTile(c.dump()));
    inv(c, "volume", "toggleMute");
    await c.until((d) => d.volume.detail.muted === true, 2000);
    await sleep(400);
    const after = accentIn(shot("mute-1", "HEADLESS-1"), sysTile(c.dump()));
    check("plates: a muted row is struck through in accent", before === 0 && after > 20, `${before} → ${after}`);

    // Opaque for 78 ms of 360: try until a shot lands in it.
    const magic = rgb(TOKENS.schemes.dark.color.magic), box = { x: 300, y: 150, w: 400, h: 200 };
    let got = null;
    const tried = [];
    for (let i = 0; i < 45 && !got; i++) {
      ipc(c, "invokeFlashAt", `${box.x} ${box.y} ${box.w} ${box.h} 14 1280 680`);
      await sleep((i % 15) * 22);
      const img = shot("flash", "HEADLESS-1");
      tried.push(img.px(box.x + box.w / 2, box.y + box.h / 2).join("/"));
      if (near(img.px(box.x + box.w / 2, box.y + box.h / 2), magic, 6)) got = img;
      else await sleep(400);
    }
    const at = (x, y) => !!got && near(got.px(x, y), magic, 10);
    check("plates: the invoke flash covers the box it is given, with its corners", at(box.x + box.w / 2, box.y + 1) && at(box.x + 1, box.y + box.h / 2)
      && at(box.x + box.w - 2, box.y + box.h / 2) && at(box.x + box.w / 2, box.y + box.h - 2)
      && !at(box.x + 1, box.y + 1) && !at(box.x - 2, box.y + box.h / 2) && !at(box.x + box.w / 2, box.y + box.h + 2), got ? "" : `never caught: ${tried.join(" ")}`);
    check("plates: a malformed box is refused", /^refused/.test(ipc(c, "invokeFlashAt", "1 2 x")) && /^refused/.test(ipc(c, "invokeFlashAt", "0 0 0 0 0 0 0")));

    const bad = c.badLogLines([/Ignoring unexpected wl_keyboard\.leave/, /UPower|login1|PowerProfiles|shellf monitor|gdbus|polkit|host portal|Network will not work/i, /shellf bluetooth: dry run/]);
    check("plates: no unexpected warnings", bad.length === 0, bad.slice(0, 5).join(" | "));
    await c.quit();
  } finally {
    if (c && c.proc.exitCode === null && c.proc.signalCode === null) await c.quit();
    bz.kill();
    try { process.kill(Number(bus[1])); } catch { /* gone */ }
  }
}

// The split tiles: the system tile's header switches its metrics (the bar lays out again, nothing
// closes it but the switch), and a lost Bluetooth adapter colours the NET header and its own row.
export async function systemTile() {
  const bus = sh("dbus-daemon", ["--session", "--fork", "--print-address=1", "--print-pid=1"]).trim().split("\n");
  const ready = join(OUT, "bluez-ready-2");
  rmSync(ready, { force: true });
  const bz = spawn("python3", [join(REPO, "tests/headless/bluez-fake.py"), ready],
    { stdio: ["pipe", "ignore", "ignore"], env: Object.assign({}, process.env, { DBUS_SYSTEM_BUS_ADDRESS: bus[0] }) });
  let c = null;
  try {
    await waitFor(() => existsSync(ready), 5000);
    c = new Shell("system-tile", { bar: { edge: "bottom" }, appearance: { scheme: "light" }, deadlines: { serviceReadyMs: 1500, processMs: 3000 } },
      { HYPRLAND_INSTANCE_SIGNATURE: undefined, DBUS_SYSTEM_BUS_ADDRESS: bus[0] });
    let r = await c.until((d) => d.bluetooth.state === "connected" && d.volume.state === "ok" && d.battery.state !== "loading", 12000);
    if (!check("system tile: starts collapsed, no metrics read", r.ms !== null && r.d.system.state === "collapsed" && r.d.system.detail.cpu === null && r.d.system.detail.memory === null, JSON.stringify(r.d?.system))) return;
    await sleep(800);
    const info = (d) => d.regions.find((x) => x.output === "HEADLESS-1");
    const tile = (d, k) => info(d).tiles.find((t) => t.type === k);
    const reg = (d, n) => info(d).regions.find((x) => x.name === n);
    const d0 = c.dump();
    check("system tile: theme and power are in it; collapsed it shows no figures", ["theme", "power"].every((n) => reg(d0, n).tileId === tile(d0, "system").id && !reg(d0, n).hidden) && tile(d0, "system").width < 140, `${tile(d0, "system").width}`);

    const vp = virtualPointer();
    try {
      await waitFor(() => /ready/.test(vp.out), 5000);
      const h = reg(d0, "system");
      await vp.click(Math.round(h.x + h.width / 2), Math.round(h.y + h.height / 2));
      r = await c.until((d) => d.system.detail.expanded && typeof d.system.detail.cpu === "number" && typeof d.system.detail.memory === "number" && typeof d.system.detail.disk === "number", 5000);
      check("system tile: a click on the header shows CPU, memory and disk", r.ms !== null, JSON.stringify(r.d?.system.detail));
      await sleep(600);
      const d1 = c.dump();
      const grew = tile(d1, "system").width - tile(d0, "system").width, decor = info(d0).tiles.find((t) => t.decor).width - info(d1).tiles.find((t) => t.decor).width;
      check("system tile: the bar lays out around it (decor gives the room, power stays at the end)", grew > 150 && Math.abs(decor - grew) <= 1
        && Math.abs(reg(d1, "power").x - reg(d0, "power").x) <= 1 && tile(d1, "clock").x === tile(d0, "clock").x, `${grew} ${decor}`);
      await vp.click(640, 300);
      ipc(c, "popover", "battery", "HEADLESS-1");
      await c.until((d) => popInfo(d).phase === "open", 3000);
      key("Escape");
      await c.until((d) => popInfo(d).phase === undefined, 3000);
      check("system tile: clicks elsewhere and other panels leave it expanded", c.dump().system.detail.expanded === true);
    } finally { vp.kill(); }

    ipc(c, "bar", "focus");
    await sleep(200);
    key("End"); key("Left"); key("Left");
    await sleep(150);
    key("Return");
    r = await c.until((d) => d.system.state === "collapsed", 2000);
    check("system tile: the header is a keyboard focus target; Enter switches it", r.ms !== null);
    key("Escape");
    check("system tile: it has no panel of its own", ipc(c, "popover", "system", "HEADLESS-1") === "refused");

    const critical = rgb(TOKENS.schemes.light.color.critical);
    const share = (img, b) => { let n = 0, all = 0; for (let y = Math.ceil(b.y + 8); y < b.y + b.height - 8; y++) for (let x = Math.ceil(b.x + 4); x < b.x + b.width - 4; x++) { all++; if (near(img.px(x, y), critical, 8)) n++; } return n / all; };
    const header = (d) => { const t = tile(d, "network"); return { x: t.x, y: t.y, width: TOKENS.space.strip.horizontalWidth + 4, height: t.height }; };
    const img0 = shot("bt-there", "HEADLESS-1");
    check("bluetooth: with its adapter there, nothing is marked", share(img0, header(c.dump())) === 0 && share(img0, reg(c.dump(), "bluetooth")) === 0);
    bz.stdin.write("unplug\n");
    r = await c.until((d) => d.bluetooth.state === "gone", 6000);
    await sleep(500);
    const dg = c.dump(), img1 = shot("bt-gone", "HEADLESS-1");
    check("bluetooth: an adapter that vanishes stays on the bar, critical: NET header and its own row, not the network's", r.ms !== null
      && !reg(dg, "bluetooth").hidden && share(img1, header(dg)) > 0.5 && share(img1, reg(dg, "bluetooth")) > 0.5 && share(img1, reg(dg, "network")) === 0,
      `${share(img1, header(dg)).toFixed(2)} ${share(img1, reg(dg, "bluetooth")).toFixed(2)} ${share(img1, reg(dg, "network")).toFixed(2)}`);
    const bad = c.badLogLines([/Ignoring unexpected wl_keyboard\.leave/, /UPower|login1|PowerProfiles|shellf monitor|gdbus|polkit|host portal|Network will not work/i]);
    check("system tile: no unexpected warnings", bad.length === 0, bad.slice(0, 5).join(" | "));
  } finally {
    if (c && c.proc.exitCode === null && c.proc.signalCode === null) await c.quit();
    bz.kill();
    try { process.kill(Number(bus[1])); } catch { /* gone */ }
  }
}

export async function missingTools() {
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
  check("missing: openMixer disabled, reason given", mix && !mix.enabled && /pavucontrol-qt is not installed/.test(mix.reason), JSON.stringify(mix));
  check("missing: no gdbus → storage unavailable, says so", d?.storage.state === "unavailable" && /gdbus is not installed/.test(d.storage.detail.error), d?.storage.detail.error);
  const nmtui = d?.network.actions.find((a) => a.id === "nmtui");
  check("missing: no terminal → nmtui hand-off disabled, reason given", nmtui && !nmtui.enabled && /no terminal/.test(nmtui.reason), JSON.stringify(nmtui));
  const bad = m.badLogLines();
  check("missing: no unexpected warnings or errors in the log", bad.length === 0, bad.slice(0, 5).join(" | "));
  await m.quit();

  // pavucontrol-qt is there, systemd-run isn't: the launch fails visibly instead of starting it
  // in the shell's own cgroup.
  const noRun = join(OUT, "minpath-norun");
  mkdirSync(noRun, { recursive: true });
  for (const t of ["sh", "busctl"]) {
    const real = sh("sh", ["-c", `command -v ${t}`]).trim();
    if (!existsSync(join(noRun, t))) symlinkSync(real, join(noRun, t));
  }
  if (!existsSync(join(noRun, "pavucontrol-qt"))) symlinkSync(join(STUBS_HANDOFF, "pavucontrol-qt"), join(noRun, "pavucontrol-qt"));
  const n = new Shell("missing-systemd-run", { deadlines: { serviceReadyMs: 1500, processMs: 3000 } },
    { HYPRLAND_INSTANCE_SIGNATURE: undefined, PATH: noRun });
  let rn = await n.until((d) => d.volume.actions.find((a) => a.id === "openMixer")?.enabled === true && d.volume.state !== "loading", 8000);
  const ansN = rn.d ? inv(n, "volume", "openMixer") : "no dump";
  rn = await n.until((d) => /systemd-run: not installed/.test(d.volume.detail.lastError), 4000);
  check("missing: no systemd-run → the launch fails, says so (no fallback into our cgroup)", ansN === "ok" && rn.ms !== null
    && !/^pavucontrol-qt/m.test(stubText(n, "calls.log")), rn.d?.volume.detail.lastError);
  const badN = n.badLogLines([/shellf launch: systemd-run: not installed/]);
  check("missing systemd-run: no other warnings", badN.length === 0, badN.slice(0, 5).join(" | "));
  await n.quit();
}

export async function compositorNone() {
  const s = new Shell("comp-none", { compositor: "none", bar: { edge: "left" }, appearance: { scheme: "light" } }, {
    HYPRLAND_INSTANCE_SIGNATURE: undefined
  });
  let r = await s.until((d) => d.compositor === "none"
    && ["clock", "battery", "network", "config", "volume", "brightness", "storage", "taskbar"].every((k) => d[k].state !== "loading"), 10000);
  const d = r.d;
  check("compositor none: starts, workspace contract is unavailable and says why", d?.compositor === "none"
    && /forced by config/.test(d.compositorReason) && ws(d, "HEADLESS-1")?.state === "unavailable", d ? `${d.compositor} ${d.compositorReason}` : "no dump");
  const others = ["clock", "volume", "brightness", "taskbar", "power", "notifications", "config"].filter((k) => !["ok", "closed", "empty", "disabled", "off", "dnd", "idle"].includes(d?.[k]?.state));
  check("compositor none: every other component works", d && others.length === 0, others.map((k) => `${k} ${d[k].state}`).join(", "));
  check("compositor none: layout (Hyprland-only) says unavailable", d?.layout?.state === "unavailable", d?.layout?.state);
  ipc(s, "popover", "battery", "HEADLESS-1");
  r = await s.until((x) => popInfo(x).mode === "inBar" && popInfo(x).phase === "open", 3000);
  check("compositor none: in-bar expansion opens cleanly", r.ms !== null);
  ipc(s, "popover", "battery", "HEADLESS-1");
  await s.until((x) => popInfo(x).phase === undefined, 3000);
  const bad = s.badLogLines([/UPower/, /Network will not work/, /Ignoring unexpected wl_keyboard\.leave/]);
  check("compositor none: no unexpected warnings", bad.length === 0, bad.slice(0, 4).join(" | "));
  await s.quit();
}

export async function activeSlots() {
  const fx = join(OUT, "workspaces-fixture.json");
  const w = (index, active, focused = false) => ({ key: `w${index}`, index, name: String(index), output: "HEADLESS-1", active, focused, urgent: false });
  writeFileSync(fx, JSON.stringify({ focusedOutput: null, workspaces: [w(1, true), w(2, false), w(3, true, true), w(4, false)] }));
  const s = new Shell("slots-ui", UICFG(), { HYPRLAND_INSTANCE_SIGNATURE: undefined, SHELLF_WORKSPACE_FIXTURE: fx });
  let r = await s.until((d) => d.compositor === "fixture" && ws(d, "HEADLESS-1")?.state === "ok" && d.tokens?.ok, 8000);
  const det = ws(r.d, "HEADLESS-1")?.detail;
  check('active slots: the contract carries both active slots; slot is the focused one; label "1+3"', r.ms !== null
    && JSON.stringify(det.activeSlots) === "[1,3]" && det.slot === 3 && ws(r.d, "HEADLESS-1").label === "1+3", JSON.stringify([ws(r.d, "HEADLESS-1")?.label, det]));
  await sleep(800);
  shot("active-slots-ui", "HEADLESS-1");
  // Live: a third tag becomes active.
  writeFileSync(fx, JSON.stringify({ focusedOutput: null, workspaces: [w(1, true), w(2, true), w(3, true, true), w(4, false)] }));
  r = await s.until((d) => JSON.stringify(ws(d, "HEADLESS-1")?.detail.activeSlots) === "[1,2,3]", 3000);
  await sleep(500);
  shot("active-slots-ui-three", "HEADLESS-1");
  check('active slots: three active tags follow live; label "1+2+3"', r.ms !== null && ws(r.d, "HEADLESS-1").label === "1+2+3");
  writeFileSync(fx, JSON.stringify({ focusedOutput: null, workspaces: [w(1, true), w(2, false), w(3, true, true), w(4, false)] }));
  await sleep(500);
  const bad = s.badLogLines();
  check("active slots: rendered with no warnings or errors", bad.length === 0, bad.slice(0, 4).join(" | "));
  await s.quit();
}
