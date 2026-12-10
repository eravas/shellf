// Headless suite: lock-greeter.mjs
import { spawn, spawnSync } from "node:child_process";
import { writeFileSync, readFileSync, mkdirSync, existsSync, rmSync, cpSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { REPO, OUT, sleep, sh, QS, STUBS, check, Shell, shot, waitFor, ipc, inv, stubText, TOKENS, rgb, near, descendants, lockFixture } from "../lib/harness.mjs";

export async function lockScreen() {
  const fx = lockFixture();
  const cfg = { bar: { edge: "left", thickness: 56 }, deadlines: { serviceReadyMs: 1500, processMs: 3000 } };
  const env = (o = {}) => Object.assign({ HYPRLAND_INSTANCE_SIGNATURE: undefined, SHELLF_LOCK_PAM_DIR: fx.pam, SHELLF_LOCK_PAM_SERVICE: "shellf-test",
    SHELLF_FAILLOCK_DIR: fx.tally, SHELLF_FAILLOCK_CONF: fx.conf, SHELLF_RUNTIME_DIR: fx.run }, o);
  const marker = join(fx.run, "locked");
  const tally = () => { try { return (sh("faillock", ["--dir", fx.tally, "--user", process.env.USER]).match(/ V\s*$/gm) ?? []).length; } catch { return -1; } };
  // ClockMonolith uses well inside its left margin (centered 420-px column starts at x=430),
  // and the popup area at (200, 60) shows ground.
  const BG = rgb(TOKENS.schemes.light.color.well);
  const px = (name, x = 440, y = 300) => shot(name, "HEADLESS-1").px(x, y);
  const POPUP_BG = rgb(TOKENS.schemes.light.color.ground);
  const type = (text) => sh("wtype", ["-s", "300", text, "-k", "Return"]);
  const st = (d) => d?.lock.state;

  const l = new Shell("lock", cfg, env({ SHELLF_NOTIFICATIONS: "on" }));
  let r = await l.until((d) => st(d) === "unlocked" && d.notifications.state === "ok", 8000);
  check("lock: starts unlocked; lockCheck ready (test PAM service readable)", r.ms !== null && ipc(l, "lockCheck") === "ready", ipc(l, "lockCheck"));
  if (r.ms === null) { await l.quit(); return; }
  const before = px("lock-0-unlocked");

  // Stage 10e: the idle daemon's lock command returns only once the lock is confirmed shown.
  const lockCmd = (env2) => {
    const t0 = Date.now();
    const p = spawnSync("sh", [join(REPO, "scripts/lock-cmd")], { encoding: "utf8", timeout: 10000,
      env: Object.assign({}, process.env, { SHELLF_PID: String(l.proc.pid), SHELLF_RUNTIME_DIR: fx.run }, env2) });
    return { code: p.status, ms: Date.now() - t0, err: p.stderr };
  };
  const lc = lockCmd({});
  const atReturn = l.dump();
  check("lock-cmd: exit 0 only once the compositor confirmed the lock (state 'locked', marker 'locked' when it returns)",
    lc.code === 0 && st(atReturn) === "locked" && readFileSync(marker, "utf8").trim() === "locked", JSON.stringify([lc, st(atReturn)]));
  r = await l.until((d) => st(d) === "locked", 4000);
  await sleep(400);
  check("lock: the compositor granted it (locked), the marker is written, the screen is the lock surface",
    r.ms !== null && existsSync(marker) && near(px("lock-1-locked"), BG) && !near(before, BG), JSON.stringify(px("lock-1b")));
  check("lock: a second request while locked does nothing ('already')", ipc(l, "lock") === "already");
  // The timeout path: shellf answers "already", but the marker it would confirm is not where
  // this lock-cmd looks (another runtime dir), so confirmation never comes.
  mkdirSync(join(fx.root, "elsewhere"), { recursive: true });
  const lt = lockCmd({ SHELLF_RUNTIME_DIR: join(fx.root, "elsewhere"), SHELLF_LOCK_TIMEOUT_MS: "800" });
  check("lock-cmd: no confirmation → exit 1 after the bounded wait (800 ms here), with a log line",
    lt.code === 1 && lt.ms >= 750 && lt.ms < 4000 && /not confirmed within 800 ms/.test(lt.err), JSON.stringify(lt));
  check("lock: no unlock action exists", !r.d.lock.actions.some((a) => /unlock/i.test(a.id)));

  // A notification while locked: history, no popup; the lock surface stays on top.
  sh("notify-send", ["-a", "t", "SECRET-SUBJECT", "private body"]);
  r = await l.until((d) => d.notifications.detail.items.some((x) => x.summary === "SECRET-SUBJECT"), 3000);
  await sleep(400);
  check("lock: a notification while locked goes to history; the screen still shows only the lock surface (popup area)",
    r.ms !== null && near(px("lock-2-notified", 200, 60), POPUP_BG), JSON.stringify(px("lock-2b", 200, 60)));

  // Wrong password by keyboard: counted (faillock), attempts left shown.
  type("nope");
  r = await l.until((d) => st(d) === "wrong" && d.lock.detail.attemptsLeft === 2, 6000);
  check("lock: wrong password → 'wrong', 2 attempts left, one faillock entry", r.ms !== null && tally() === 1 && r.d.lock.detail.hint === "2 attempts left before a 6-second lockout.",
    JSON.stringify([st(r.d), r.d?.lock.detail.attemptsLeft, tally(), r.d?.lock.detail.hint]));
  // Esc and an empty Enter never start PAM: no new failure.
  sh("wtype", ["-s", "300", "abc", "-k", "Escape", "-k", "Return"]);
  await sleep(2500);
  r = { d: l.dump() };
  check("lock: typing, Esc and an empty Enter don't run PAM (no new faillock entry, still 'wrong')", st(r.d) === "wrong" && tally() === 1, `${st(r.d)} tally ${tally()}`);
  // Caps Lock: indicator. Under Sway it is inferred from letters: a capital without Shift
  // means caps lock is on (wtype sends the capital's keysym itself, no Shift: the same
  // signal a real Caps Lock gives). Hyprland's hyprctl path is Tier B.
  sh("wtype", ["-s", "300", "X"]);
  r = await l.until((d) => d.lock.detail.caps === "on", 3000);
  await sleep(300);
  shot("lock-3-caps", "HEADLESS-1");
  check("lock: Caps Lock → indicator on", r.ms !== null, r.d?.lock.detail.caps);
  sh("wtype", ["-s", "300", "x", "-k", "Escape"]);
  r = await l.until((d) => d.lock.detail.caps === "off", 3000);
  check("lock: a lowercase letter → off again", r.ms !== null);

  type("test-pass");
  r = await l.until((d) => st(d) === "unlocked", 6000);
  await sleep(500);
  check("lock: the right password unlocks; marker gone; faillock reset by its success", r.ms !== null && !existsSync(marker) && tally() === 0 && !near(px("lock-4-unlocked"), BG));

  // Lockout: three wrong → locked out, no submit; it ends after unlock_time.
  ipc(l, "lock");
  await l.until((d) => st(d) === "locked", 4000);
  await sleep(400);
  for (const w of ["w1", "w2", "w3"]) {
    type(w);
    await l.until((d) => ["wrong", "lockedOut"].includes(st(d)) && d.lock.detail.failures >= (w === "w1" ? 1 : w === "w2" ? 2 : 3), 6000);
    await sleep(300);
  }
  r = await l.until((d) => st(d) === "lockedOut", 3000);
  await sleep(300);
  shot("lock-5-lockedout", "HEADLESS-1");
  check("lock: three wrong → lockedOut with its end time; submit disabled", r.ms !== null && /Locked out until \d\d:\d\d/.test(r.d.lock.detail.lockoutText)
    && inv(l, "lock", "submit", { password: "test-pass" }) === "refused", JSON.stringify(r.d?.lock.detail));
  r = await l.until((d) => st(d) === "locked", 10000);
  check("lock: the lockout ends on its own after unlock_time", r.ms !== null);
  await sleep(400);
  type("test-pass");
  r = await l.until((d) => st(d) === "unlocked", 6000);
  check("lock: …then the right password unlocks", r.ms !== null);

  // shellf killed while locked: the session stays locked; a new shellf takes the lock back.
  ipc(l, "lock");
  await l.until((d) => st(d) === "locked", 4000);
  // Its children (udevadm, findmnt, gdbus …) outlive a SIGKILL; under systemd the unit's
  // cgroup goes with it, here they are reaped by hand (as in the polkit section).
  const lkids = descendants(l.proc.pid);
  l.proc.kill("SIGKILL");
  for (const k of lkids) { try { process.kill(Number(k), "SIGTERM"); } catch { /* gone */ } }
  await sleep(800);
  writeFileSync(l.logPath, l.logText);
  const dead = px("lock-6-killed");
  check("lock: SIGKILL while locked → still locked (Sway's red 'abandoned lock'), marker kept", near(dead, [255, 0, 0]) && existsSync(marker), JSON.stringify(dead));
  const l2 = new Shell("lock-restart", cfg, env());
  r = await l2.until((d) => st(d) === "locked", 8000);
  await sleep(400);
  check("lock: the restarted shellf locks again from the marker (takes the abandoned lock over)", r.ms !== null && near(px("lock-7-retaken"), BG)
    && /started while the session was locked/.test(l2.logText));
  // IPC quit is refused while locked: shellf keeps running and the lock surface stays up.
  const quitReply = ipc(l2, "quit");
  await sleep(1500);
  writeFileSync(l2.logPath, l2.logText);
  check("lock: quit while locked is refused → still running, still locked", /refused/.test(quitReply) && l2.proc.exitCode === null
    && l2.proc.signalCode === null && near(px("lock-8-quit"), BG), JSON.stringify(quitReply));
  const l2kids = descendants(l2.proc.pid);
  l2.proc.kill("SIGKILL");   // so the next instance can take the lock over
  for (const k of l2kids) { try { process.kill(Number(k), "SIGTERM"); } catch { /* gone */ } }
  await sleep(800);
  // A live reload while locked (a copy of the repo, so the working tree isn't touched).
  const copy = join(OUT, "repo-copy");
  rmSync(copy, { recursive: true, force: true });
  cpSync(REPO, copy, { recursive: true, filter: (src) => !src.endsWith("/.git") && !src.includes("/.git/") && !src.includes("/tests/") && !src.includes("/docs/") });
  const l3 = new Shell("lock-reload", cfg, env(), null, copy);
  r = await l3.until((d) => st(d) === "locked", 8000);
  writeFileSync(join(copy, "shell.qml"), readFileSync(join(copy, "shell.qml"), "utf8") + "\n// touched by the test\n");
  await waitFor(() => /Reloading configuration|Configuration Loaded/.test(l3.logText.split("touched")[0]) && (l3.logText.match(/Configuration Loaded/g) ?? []).length >= 2, 8000);
  r = await l3.until((d) => st(d) === "locked", 5000);
  await sleep(500);
  check("lock: a live reload while locked keeps the lock (screen still the lock surface)", r.ms !== null && near(px("lock-9-reloaded"), BG)
    && (l3.logText.match(/Configuration Loaded/g) ?? []).length >= 2, `${(l3.logText.match(/Configuration Loaded/g) ?? []).length} loads`);
  type("test-pass");
  r = await l3.until((d) => st(d) === "unlocked", 6000);
  await sleep(500);
  check("lock: …and unlocks with the password", r.ms !== null && !existsSync(marker) && !near(px("lock-10"), BG));
  await l3.quit();

  // Another client holds the lock: the compositor refuses ours → the fallback locker.
  const hold = spawn(QS, ["-p", fx.holder], { stdio: "ignore", env: Object.assign({}, process.env, { HYPRLAND_INSTANCE_SIGNATURE: "" }) });
  await sleep(2500);
  sh("qs", ["ipc", "--pid", String(hold.pid), "call", "h", "lock"]);
  await sleep(800);
  const f = new Shell("lock-fallback", cfg, env());
  r = await f.until((d) => st(d) === "unlocked" && d.lock.detail.lastError === "" , 6000);
  ipc(f, "lock");
  r = await f.until((d) => /started swaylock instead/.test(d.lock.detail.lastError), 6000);
  check("lock: the compositor refuses (another lock is up) → fallback swaylock started, said so, shellf unlocked",
    r.ms !== null && st(r.d) === "unlocked" && await waitFor(() => /^swaylock/m.test(stubText(f, "calls.log")), 3000) !== null, r.d?.lock.detail.lastError);
  sh("qs", ["ipc", "--pid", String(hold.pid), "call", "h", "unlock"]);
  await sleep(500);
  hold.kill();
  const badF = f.badLogLines([/shellf lock: /, /Ignoring unexpected wl_keyboard\.leave/]);
  check("lock-fallback: no other warnings", badF.length === 0, badF.slice(0, 5).join(" | "));
  await f.quit();

  // No PAM service: shellf refuses to lock (the lock_cmd's swaylock then locks).
  const n = new Shell("lock-nopam", cfg, env({ SHELLF_LOCK_PAM_SERVICE: "no-such-service" }));
  r = await n.until((d) => d.lock.state === "unlocked", 5000);
  await sleep(1000);
  const why = ipc(n, "lock");
  check("lock: no PAM service → refused with the reason, never locked", /^refused: PAM service no-such-service not readable/.test(why) && st(n.dump()) === "unlocked", why);
  await n.quit();
  check("lock: the screen is unlocked at the end of the section", !near(px("lock-11-end"), BG) && !near(px("lock-11b"), [255, 0, 0]));
}

export async function greeter() {
  const spawnGreeter = (tag, extraEnv = {}) => {
    const childEnv = Object.assign({}, process.env, {
      SHELLF_DRY_RUN: "1",
      PIPEWIRE_REMOTE: join(OUT, "no-pipewire"),
      PATH: `${STUBS}:${process.env.PATH}`,
    }, extraEnv);
    for (const [k, v] of Object.entries(extraEnv)) if (v === undefined) delete childEnv[k];
    const proc = spawn(QS, ["-n", "--no-color", "-p", join(REPO, "greeter.qml")], { env: childEnv, stdio: ["ignore", "pipe", "pipe"] });
    let logText = "";
    const add = (d) => { logText += d.toString(); };
    proc.stdout.on("data", add);
    proc.stderr.on("data", add);
    const exited = new Promise((r) => proc.on("exit", (code, signal) => r({ code, signal })));
    const call = (fn, ...args) => sh("qs", ["ipc", "--pid", String(proc.pid), "call", "greeter", fn, ...args]).trim();
    const status = () => JSON.parse(call("status"));
    const until = async (pred, ms) => {
      const t0 = Date.now();
      let last = null;
      while (Date.now() - t0 < ms) {
        try { last = status(); if (pred(last)) return { d: last, ms: Date.now() - t0 }; } catch { /* starting */ }
        await sleep(100);
      }
      return { d: last, ms: null };
    };
    const badLogs = (allow = []) => logText.split("\n")
      .filter((l) => /\b(WARN|ERROR|CRIT)\b/.test(l))
      // wtype's keyboard comes and goes: Sway sends a stray leave (as in the ui suite); the test dir has no wallpaper.
      .filter((l) => ![/built against Qt/, /register with host portal/, /Ignoring unexpected wl_keyboard\.leave/, /GreeterScene\.qml.*Cannot open: .*wallpaper\.png/, /Failed to connect pipewire context/, ...allow].some((re) => re.test(l)));
    const finish = async (expectQuit = true) => {
      if (expectQuit) {
        try { call("quit"); } catch { /* already gone */ }
      } else {
        proc.kill("SIGTERM");
      }
      const r = await Promise.race([exited, sleep(5000).then(() => null)]);
      writeFileSync(join(OUT, `${tag}.qs.log`), logText);
      if (r === null) { proc.kill("SIGKILL"); return null; }
      return r;
    };
    return { proc, exited, call, status, until, badLogs, finish, get logText() { return logText; } };
  };

  // ---- 1. Preview mode with built-in UI (GREETD_SOCK unset)
  const g1 = spawnGreeter("greeter-preview", { GREETD_SOCK: undefined, SHELLF_GREETER_FALLBACK: undefined });
  try {
    let r = await g1.until((d) => d.skinLoaded === true && d.sessions.length > 0 && d.users.length > 0, 8000);
    check("greeter preview: starts with built-in UI, users, and sessions (GREETD_SOCK unset)",
      r.ms !== null && r.d.available === false && r.d.fallback === false && r.d.scheme === "light",
      JSON.stringify(r.d));

    await sleep(300);
    const imgLight = shot("greeter-preview-light", "HEADLESS-1");
    let nonBlack = 0;
    for (let y = Math.floor(imgLight.h * 0.25); y < Math.floor(imgLight.h * 0.75); y += 8) {
      for (let x = Math.floor(imgLight.w * 0.35); x < Math.floor(imgLight.w * 0.65); x += 8) {
        const [pr, pg, pb] = imgLight.px(x, y);
        if (pr + pg + pb > 40) nonBlack++;
      }
    }
    const bgLight = imgLight.px(80, 80).reduce((a, b) => a + b, 0);
    check("greeter preview: renders visible non-blank window on screen", nonBlack > 20, `pixels=${nonBlack}`);

    const schemeAns = g1.call("setScheme", "dark");
    r = await g1.until((d) => d.scheme === "dark", 2000);
    await sleep(250);
    const bgDark = shot("greeter-preview-dark", "HEADLESS-1").px(80, 80).reduce((a, b) => a + b, 0);
    check("greeter preview: dark scheme toggle updates state and rendered ground",
      schemeAns === "ok" && r.ms !== null && bgLight > 500 && bgDark < 100,
      JSON.stringify({ d: r.d, bgLight, bgDark }));

    const ex = await g1.finish(true);
    const bad = g1.badLogs();
    check("greeter preview: quits cleanly on IPC with no unexpected warnings", ex && ex.code === 0 && bad.length === 0,
      `exit=${JSON.stringify(ex)} warn=${JSON.stringify(bad.slice(0, 3))}`);
  } finally {
    try { g1.proc.kill("SIGKILL"); } catch { /* gone */ }
  }

  // ---- 2. Fallback mode (SHELLF_GREETER_FALLBACK=1)
  const g2 = spawnGreeter("greeter-fallback", { GREETD_SOCK: undefined, SHELLF_GREETER_FALLBACK: "1" });
  try {
    const r = await g2.until((d) => d.fallback === true && d.sessions.length > 0, 8000);
    await sleep(250);
    const fbImg = shot("greeter-fallback", "HEADLESS-1");
    let fbNonBlack = 0;
    for (let y = Math.floor(fbImg.h * 0.3); y < Math.floor(fbImg.h * 0.7); y += 8) {
      for (let x = Math.floor(fbImg.w * 0.35); x < Math.floor(fbImg.w * 0.65); x += 8) {
        const [pr, pg, pb] = fbImg.px(x, y);
        if (pr + pg + pb > 40) fbNonBlack++;
      }
    }
    check("greeter fallback: activates visible built-in fallback login view when skin disabled",
      r.ms !== null && r.d.skinLoaded === false && r.d.available === false && fbNonBlack > 20,
      JSON.stringify({ d: r.d, fbNonBlack }));
    const ex = await g2.finish(true);
    const bad = g2.badLogs();
    check("greeter fallback: quits cleanly on IPC with no unexpected warnings", ex && ex.code === 0 && bad.length === 0,
      `exit=${JSON.stringify(ex)} warn=${JSON.stringify(bad.slice(0, 3))}`);
  } finally {
    try { g2.proc.kill("SIGKILL"); } catch { /* gone */ }
  }

  // ---- 3. Mock greetd daemon IPC: auth failure, readyToLaunch -> transition -> Greetd.launch(), and production IPC refusal
  const sockPath = join(OUT, "mock-greetd.sock");
  try { rmSync(sockPath, { force: true }); } catch { /* none */ }
  const events = [];
  let tReady = 0;
  let tLaunch = 0;
  let launchedReq = null;
  let expectingPass = false;

  const sendMsg = (sock, obj) => {
    const body = Buffer.from(JSON.stringify(obj), "utf8");
    const hdr = Buffer.alloc(4);
    hdr.writeUInt32LE(body.length, 0);
    sock.write(Buffer.concat([hdr, body]));
  };

  const srv = createServer((conn) => {
    let buf = Buffer.alloc(0);
    conn.on("data", (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      while (buf.length >= 4) {
        const len = buf.readUInt32LE(0);
        if (buf.length < 4 + len) break;
        const raw = buf.subarray(4, 4 + len).toString("utf8");
        buf = buf.subarray(4 + len);
        const msg = JSON.parse(raw);
        events.push(msg);
        if (msg.type === "create_session") {
          expectingPass = true;
          sendMsg(conn, { type: "auth_message", auth_message_type: "secret", auth_message: "Password: " });
        } else if (msg.type === "post_auth_message_response") {
          if (expectingPass && msg.response === "wrong") {
            expectingPass = false;
            sendMsg(conn, { type: "error", error_type: "auth_error", description: "Bad password" });
          } else if (expectingPass && msg.response === "good") {
            expectingPass = false;
            tReady = Date.now();
            sendMsg(conn, { type: "success" });
          } else {
            sendMsg(conn, { type: "error", error_type: "auth_error", description: "Unexpected response" });
          }
        } else if (msg.type === "start_session") {
          tLaunch = Date.now();
          launchedReq = msg;
          sendMsg(conn, { type: "success" });
        } else if (msg.type === "cancel_session") {
          expectingPass = false;
          sendMsg(conn, { type: "success" });
        }
      }
    });
  });
  await new Promise((resolve) => srv.listen(sockPath, resolve));

  try {
    // With a greetd socket the IPC hooks refuse everything, SHELLF_GREETER_TEST or not (a login
    // screen must not be scriptable), so these runs type like a person and watch the mock greetd.
    const connected = (g) => waitFor(() => /Connected to greetd socket/.test(g.logText) && /Configuration Loaded/.test(g.logText), 8000);
    const answered = (response) => events.some((e) => e.type === "post_auth_message_response" && e.response === response);
    const login = async (password) => { sh("wtype", ["-s", "400", "-d", "40", password, "-k", "Return"], 8000); await waitFor(() => answered(password), 4000); };

    // 3a. Guard: every hook refuses while greetd is live, even with the test flag set.
    for (const flag of [undefined, "1"]) {
      const gProd = spawnGreeter("greeter-prod-guard", { GREETD_SOCK: sockPath, SHELLF_GREETER_TEST: flag });
      try {
        const up = await connected(gProd);
        await sleep(1000);
        const ans = up ? [gProd.call("status"), gProd.call("quit"), gProd.call("submitTest", "harsh", "good"), gProd.call("setScheme", "dark")] : ["not connected"];
        await gProd.finish(false);
        const bad = gProd.badLogs();
        check(`greeter guard (test flag ${flag ?? "unset"}): status, quit, submitTest and setScheme refuse when GREETD_SOCK is live`,
          ans.length === 4 && ans.every((a) => a === "refused") && events.length === 0 && bad.length === 0,
          `${JSON.stringify(ans)} events=${events.length} warn=${JSON.stringify(bad.slice(0, 3))}`);
      } finally {
        try { gProd.proc.kill("SIGKILL"); } catch { /* gone */ }
      }
    }

    // 3b. Typed wrong password -> typed good password -> close transition completes BEFORE Greetd.launch().
    events.length = 0;
    const gLive = spawnGreeter("greeter-live", { GREETD_SOCK: sockPath });
    try {
      check("greeter live: connects to GREETD_SOCK", !!(await connected(gLive)));
      await sleep(1500);
      await login("wrong");
      check("greeter live: a wrong password reaches greetd and starts no session", answered("wrong") && launchedReq === null && gLive.proc.exitCode === null);
      await sleep(1000);

      tReady = 0; tLaunch = 0; launchedReq = null;
      await login("good");
      const ex = await Promise.race([gLive.exited, sleep(6000).then(() => null)]);
      const delayMs = tLaunch - tReady;
      const env = launchedReq?.env ?? [];
      // Quickshell 0.3.2 sends cancel_session automatically after auth_error while already Inactive,
      // then logs this single message when the spec-compliant daemon replies {"type":"success"}.
      const bad = gLive.badLogs([/quickshell\.service\.greetd: Received unexpected greetd response "\{\\"type\\":\\"success\\"\}"/]);
      writeFileSync(join(OUT, "greeter-live.qs.log"), gLive.logText ?? "");
      const hasUserCreate = events.some((e) => e.type === "create_session" && !!e.username);
      const leakedSecret = /"response":"(wrong|good)"/.test(gLive.logText) || gLive.logText.includes("good");
      check("greeter live: waits for UI close transition before Greetd.launch(), passes user+env, and hides secrets",
        ex !== null && ex.code === 0 && hasUserCreate && !leakedSecret
        && tReady > 0 && tLaunch > 0 && delayMs >= 120 && delayMs <= 450
        && Array.isArray(launchedReq?.cmd) && launchedReq.cmd.length > 0
        && env.includes("XDG_SESSION_TYPE=wayland") && env.some((e) => e.startsWith("XDG_SESSION_DESKTOP="))
        && bad.length === 0,
        `ex=${JSON.stringify(ex)} delayMs=${delayMs} hasUser=${hasUserCreate} leaked=${leakedSecret} req=${JSON.stringify(launchedReq)} warn=${JSON.stringify(bad.slice(0, 3))}`);
    } finally {
      try { gLive.proc.kill("SIGKILL"); } catch { /* gone */ }
    }

    // 3c. Fallback view end-to-end login, typed, with mock GREETD_SOCK.
    events.length = 0; tReady = 0; tLaunch = 0; launchedReq = null;
    const gFbLive = spawnGreeter("greeter-fb-live", { GREETD_SOCK: sockPath, SHELLF_GREETER_FALLBACK: "1" });
    try {
      const up = await connected(gFbLive);
      await sleep(1500);
      if (up) await login("good");
      const ex = await Promise.race([gFbLive.exited, sleep(6000).then(() => null)]);
      const bad = gFbLive.badLogs();
      writeFileSync(join(OUT, "greeter-fb-live.qs.log"), gFbLive.logText ?? "");
      check("greeter fallback live: authenticates and launches session cleanly via mock GREETD_SOCK",
        up && ex !== null && ex.code === 0 && Array.isArray(launchedReq?.cmd) && launchedReq.cmd.length > 0 && bad.length === 0,
        JSON.stringify({ up: !!up, ex, req: launchedReq, warn: bad.slice(0, 3) }));
    } finally {
      try { gFbLive.proc.kill("SIGKILL"); } catch { /* gone */ }
    }
  } finally {
    await new Promise((resolve) => srv.close(resolve));
    try { rmSync(sockPath, { force: true }); } catch { /* none */ }
  }
}
