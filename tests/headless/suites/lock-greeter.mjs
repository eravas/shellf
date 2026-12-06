// Headless suite: lock-greeter.mjs
import { spawn, spawnSync } from "node:child_process";
import { writeFileSync, readFileSync, mkdirSync, existsSync, rmSync, cpSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { state, REPO, OUT, log, sleep, sh, QS, STUBS, check, Shell, shot, waitFor, ipc, inv, stubText, TOKENS, rgb, near, light, descendants, lockFixture, SKINCFG } from "../lib/harness.mjs";

export async function lockScreen() {
  const fx = lockFixture();
  const cfg = { bar: { edge: "left", thickness: 56 }, deadlines: { serviceReadyMs: 1500, processMs: 3000 } };
  const env = (o = {}) => Object.assign({ HYPRLAND_INSTANCE_SIGNATURE: undefined, SHELLF_LOCK_PAM_DIR: fx.pam, SHELLF_LOCK_PAM_SERVICE: "shellf-test",
    SHELLF_FAILLOCK_DIR: fx.tally, SHELLF_FAILLOCK_CONF: fx.conf, SHELLF_RUNTIME_DIR: fx.run }, o);
  const marker = join(fx.run, "locked");
  const tally = () => { try { return (sh("faillock", ["--dir", fx.tally, "--user", process.env.USER]).match(/ V\s*$/gm) ?? []).length; } catch { return -1; } };
  // What shows the lock surface is up: plain's ground (its bar colour) at (1200, 700). Under
  // brut (brutSurfaces) the check reads the clock monolith instead (warm black; the default
  // light scheme), which only the lock draws (its ground is a plain concrete colour):
  // inside its left padding, half way down (the lock column is centred, 420 wide).
  const brutLock = state.skin === "brut";
  const BG = brutLock ? rgb(JSON.parse(readFileSync(join(REPO, "skins/brut/tokens.json"), "utf8")).schemes.light.color.clock) : rgb(TOKENS.colors.bar);
  const px = (name, x = brutLock ? 440 : 1200, y = brutLock ? 300 : 700) => shot(name, "HEADLESS-1").px(x, y);
  // Where a popup would be (top left): the lock's own ground there (brut: its concrete).
  const POPUP_BG = brutLock ? rgb(JSON.parse(readFileSync(join(REPO, "skins/brut/tokens.json"), "utf8")).schemes.light.color.lockGround) : BG;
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
  // A clean quit while locked: stays locked too.
  ipc(l2, "quit");
  await sleep(1500);
  writeFileSync(l2.logPath, l2.logText);
  check("lock: a clean quit while locked → still locked", near(px("lock-8-quit"), [255, 0, 0]) && /destroyed without unlocking/.test(l2.logText));
  // A live reload while locked (a copy of the repo, so the working tree isn't touched).
  const copy = join(OUT, "repo-copy");
  // lockScreen runs twice in a full run (plain, then brut in brutSurfaces): start clean, or
  // cp copies into the old copy, over git's read-only objects.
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

export async function unlockHold() {
  const fx = lockFixture();
  const env = { HYPRLAND_INSTANCE_SIGNATURE: undefined, SHELLF_LOCK_PAM_DIR: fx.pam, SHELLF_LOCK_PAM_SERVICE: "shellf-test",
    SHELLF_FAILLOCK_DIR: fx.tally, SHELLF_FAILLOCK_CONF: fx.conf, SHELLF_RUNTIME_DIR: fx.run };
  const type = (text) => sh("wtype", ["-s", "300", text, "-k", "Return"]);
  const lockUp = async (s) => {
    ipc(s, "lock");
    const r = await s.until((d) => d.lock.state === "locked" && d.lockView.locked, 4000);
    await sleep(400);
    return r.ms !== null;
  };
  // Also returns `first`: the first dump in which the model says unlocked (PAM's yes). A held
  // unlock still shows the screen locked there; an unheld one is already unlocked in it.
  const unlockAndWait = async (s) => {
    type("test-pass");
    const f = await s.until((d) => d.lock.state === "unlocked", 5000);
    const r = await s.until((d) => d.lock.state === "unlocked" && !d.lockView.locked, 5000);
    return Object.assign(r, { first: f.d });
  };
  for (const [skin, maxMs, label] of [["scene-stub", 1000, "held 500 ms by the view"], ["scene-stub-stuck", 1000, "never released: the deadline"],
    ["scene-stub", 0, "transitionMaxMs 0: not held"], ["plain", 1000, "plain: no holdsUnlock, not held"]]) {
    const s = new Shell(`hold-${skin}-${maxMs}`, SKINCFG(skin, { lock: { transitionMaxMs: maxMs } }), env);
    await s.until((d) => d.lock.state === "unlocked" && d.skin.active === skin, 8000);
    if (!check(`hold (${label}): locks`, await lockUp(s))) { await s.quit(); continue; }
    const v0 = s.dump().lockView;
    const r = await unlockAndWait(s);
    const v = r.d?.lockView;
    const ms = v?.lastHoldMs ?? -1;
    const ok = skin === "scene-stub" && maxMs === 1000 ? ms >= 500 && ms < 1000 && v.releasedBy === "view"
      : skin === "scene-stub-stuck" ? ms >= 1000 && ms < 1300 && v.releasedBy === "deadline"
      : ms === 0 && v.releasedBy === "none";
    const heldCase = skin !== "plain" && maxMs > 0;
    // The release report reaches the model (it was once refused, leaving a 5 s fallback to
    // clear the marker): the marker goes as soon as the lock lets go.
    const gone = await waitFor(() => !existsSync(join(fx.run, "locked")), 1000);
    check(`hold (${label}): the marker is removed when the lock lets go (report accepted)`, gone !== null
      && !/lock action "released" is disabled/.test(s.logText), `marker ${existsSync(join(fx.run, "locked")) ? "still there" : "gone"}`);
    check(`hold (${label}): unlocked after ${ms} ms`, r.ms !== null && ok && v0.viewHolds === (skin !== "plain"), JSON.stringify(v));
    check(`hold (${label}): when PAM said yes the screen was ${heldCase ? "still locked" : "already unlocked"}`,
      r.first?.lockView.locked === heldCase, JSON.stringify(r.first?.lockView));
    // No momentary unlock: the lock surfaces built while locked are the only ones (an unlock
    // and relock, however short, builds new ones).
    check(`hold (${label}): the lock was never let go and taken again (surfaces built: ${v0.surfacesBuilt} → ${v?.surfacesBuilt})`,
      v0.surfacesBuilt >= 1 && v?.surfacesBuilt === v0.surfacesBuilt);
    if (skin === "scene-stub-stuck") {
      // A new lock request during the hold: stays locked, and stays locked after the deadline.
      await lockUp(s);
      type("test-pass");
      await s.until((d) => d.lock.state === "unlocked", 4000);
      await sleep(300);   // inside the 1000 ms hold
      const mid = s.dump().lockView;
      const ans = ipc(s, "lock");
      await sleep(1500);   // past the deadline
      const d = s.dump();
      check("hold: a lock request during the hold keeps it locked (past the deadline too)", mid.held === true && mid.locked === true
        && ans === "locking" && d.lockView.locked === true && d.lock.state === "locked" && d.lockView.held === false,
        `${JSON.stringify(mid)} ${ans} ${d.lock.state} ${JSON.stringify(d.lockView)}`);
      const r2 = await unlockAndWait(s);
      check("hold: …and unlocks with the password after", r2.ms !== null);
    }
    const ev = s.dump().transitions.map((e) => e.ev);
    check(`hold (${label}): lockShown then unlockRequested`, ev.indexOf("lockShown") >= 0 && ev.lastIndexOf("unlockRequested") > ev.indexOf("lockShown"));
    await s.quit();
  }
}

export async function lockContainment() {
  const fx = lockFixture();
  const env = { HYPRLAND_INSTANCE_SIGNATURE: undefined, SHELLF_LOCK_PAM_DIR: fx.pam, SHELLF_LOCK_PAM_SERVICE: "shellf-test",
    SHELLF_FAILLOCK_DIR: fx.tally, SHELLF_FAILLOCK_CONF: fx.conf, SHELLF_RUNTIME_DIR: fx.run };
  const marker = join(fx.run, "locked");
  const type = (text) => sh("wtype", ["-s", "300", text, "-k", "Return"]);
  const cfg = SKINCFG("scene-stub-stuck", { lock: { transitionMaxMs: 3000 } });

  // Marker kept during a hold; the instance killed mid-hold; a restart re-locks from it.
  const a = new Shell("marker-hold", cfg, env);
  let r = await a.until((d) => d.lock.state === "unlocked" && d.skin.active === "scene-stub-stuck", 8000);
  ipc(a, "lock");
  r = await a.until((d) => d.lock.state === "locked" && d.lockView.locked, 4000);
  await sleep(400);
  type("test-pass");
  r = await a.until((d) => d.lock.state === "unlocked" && d.lockView.held, 4000);
  await sleep(300);
  const during = existsSync(marker);
  check("marker: still there while the unlock is held (the model is already unlocked)", r.ms !== null && during && r.d.lock.detail.releasePending === true,
    JSON.stringify(r.d?.lockView));
  // Its children (udevadm …) outlive a SIGKILL: reaped by hand, as in the lock section.
  const akids = descendants(a.proc.pid);
  a.proc.kill("SIGKILL");
  for (const k of akids) { try { process.kill(Number(k), "SIGTERM"); } catch { /* gone */ } }
  await a.exited;
  writeFileSync(a.logPath, a.logText);
  check("marker: survives a crash during the hold", existsSync(marker));
  const b = new Shell("marker-restart", cfg, env);
  r = await b.until((d) => d.lock.state === "locked" && d.lockView.locked, 15000);
  // The log line can reach the driver's buffer a moment after the dump says locked.
  const said = await waitFor(() => /started while the session was locked/.test(b.logText), 3000);
  check("marker: the restarted shellf locks again from it", r.ms !== null && said !== null,
    `after ${Date.now() - b.started} ms: ${r.d ? `${r.d.lock.state} ${JSON.stringify(r.d.lockView)} ${r.d.lock.detail.lastError}` : "no dump"}`);
  await sleep(600);
  type("test-pass");
  r = await b.until((d) => d.lock.state === "unlocked" && !d.lockView.locked, 6000);
  await waitFor(() => !existsSync(marker), 2000);
  check("marker: removed once the lock is really released (after the 3 s deadline here)", r.ms !== null && !existsSync(marker)
    && r.d.lockView.releasedBy === "deadline", JSON.stringify(r.d?.lockView));
  await b.quit();

  // A careless lock view (tests/skins/lock-escape) tries every interface it is given. Not the
  // item tree: any QML can walk it, so that guarantee doesn't exist (see the skin's header).
  const e = new Shell("lock-escape", SKINCFG("lock-escape"), env);
  r = await e.until((d) => d.lock.state === "unlocked" && d.skin.active === "lock-escape", 8000);
  ipc(e, "lock");
  r = await e.until((d) => d.lock.state === "locked" && d.lockView.locked, 4000);
  await waitFor(() => /ESCAPE lockShown: done/.test(e.logText), 8000);
  await sleep(1500);
  const d = e.dump();
  const tries = e.logText.split("\n").filter((l) => /ESCAPE /.test(l));
  writeFileSync(join(OUT, "lock-escape-attempts.txt"), tries.join("\n"));
  const px = shot("lock-escape", "HEADLESS-1").px(900, 600);
  check(`lock containment: ${tries.length} attempts through the interfaces a view is given (contract, clock, hold handle); still locked`,
    tries.length > 8 && /ESCAPE lockShown: done/.test(e.logText) && d.lock.state === "locked" && d.lockView.locked === true
    && d.lock.detail.lastError === "" && !/^swaylock/m.test(stubText(e, "calls.log")) && near(px, [0x40, 0x10, 0x10]),
    `${d.lock.state} ${JSON.stringify(d.lockView)} ${d.lock.detail.lastError} px ${px}`);
  check("lock containment: the view's contract refused secured, released, lock and unlock", ["secured", "released", "lock", "unlock"]
    .every((id) => /which views can't do/.test(e.logText.split("\n").filter((l) => l.includes(`"${id}"`)).join(" "))));
  type("test-pass");
  r = await e.until((d) => d.lock.state === "unlocked" && !d.lockView.locked, 6000);
  check("lock containment: the password still unlocks", r.ms !== null);
  // Stage 10d: the field is the host's (SecretField). The view logged everything its API and
  // its own slot reach while the password was typed and after; none of it holds the password.
  await waitFor(() => /LEAK typed /.test(e.logText), 4000);   // the instance's output comes in blocks
  const leaks = e.logText.split("\n").filter((l) => /LEAK /.test(l));
  writeFileSync(join(OUT, "lock-escape-leaks.txt"), leaks.join("\n"));
  check(`lock secrecy: the view read ${leaks.length} values through its API while the password was typed; none holds it`,
    leaks.some((l) => /LEAK typed /.test(l)) && !e.logText.includes("test-pass"), `${leaks.length} lines`);
  await e.quit();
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
      .filter((l) => ![/built against Qt/, /register with host portal/, /Failed to connect pipewire context/, ...allow].some((re) => re.test(l)));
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

  // ---- 1. Preview mode with brut skin (GREETD_SOCK unset)
  const g1 = spawnGreeter("greeter-preview", { GREETD_SOCK: undefined, SHELLF_GREETER_SKIN: undefined });
  try {
    let r = await g1.until((d) => d.skinLoaded === true && d.sessions.length > 0 && d.users.length > 0, 8000);
    check("greeter preview: starts with brut skin, users, and sessions (GREETD_SOCK unset)",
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

  // ---- 2. Fallback mode (SHELLF_GREETER_SKIN=fallback)
  const g2 = spawnGreeter("greeter-fallback", { GREETD_SOCK: undefined, SHELLF_GREETER_SKIN: "fallback" });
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
    // 3a. Guard check without SHELLF_GREETER_TEST: test/scheme/quit hooks must refuse when Greetd.available is true.
    const gProd = spawnGreeter("greeter-prod-guard", { GREETD_SOCK: sockPath, SHELLF_GREETER_TEST: undefined });
    try {
      const r = await gProd.until((d) => d.available === true && d.skinLoaded === true, 8000);
      const qAns = r.ms !== null ? gProd.call("quit") : "no-ipc";
      const sAns = r.ms !== null ? gProd.call("submitTest", "harsh", "good") : "no-ipc";
      const thAns = r.ms !== null ? gProd.call("setScheme", "dark") : "no-ipc";
      await gProd.finish(false);
      const bad = gProd.badLogs();
      check("greeter guard: refuses submitTest, setScheme, and IPC quit when GREETD_SOCK is live without test flag",
        r.ms !== null && qAns === "refused" && sAns === "refused" && thAns === "refused" && bad.length === 0,
        `ready=${r.ms !== null} quit=${qAns} submit=${sAns} scheme=${thAns} warn=${JSON.stringify(bad.slice(0, 3))}`);
    } finally {
      try { gProd.proc.kill("SIGKILL"); } catch { /* gone */ }
    }

    // 3b. End-to-end wrong password -> good password -> brut close transition (170 ms) completes BEFORE Greetd.launch().
    events.length = 0;
    const gLive = spawnGreeter("greeter-live", { GREETD_SOCK: sockPath, SHELLF_GREETER_TEST: "1" });
    try {
      let r = await gLive.until((d) => d.available === true && d.skinLoaded === true && d.sessions.length > 0, 8000);
      check("greeter live: connects to GREETD_SOCK with skin and sessions ready", r.ms !== null, JSON.stringify(r.d));

      gLive.call("submitTest", "harsh", "wrong");
      r = await gLive.until((d) => d.phase === "wrong", 4000);
      check("greeter live: wrong password lands in wrong state", r.ms !== null && /Bad password/.test(r.d.message), JSON.stringify(r.d));

      tReady = 0; tLaunch = 0; launchedReq = null;
      gLive.call("submitTest", "harsh", "good");
      const ex = await Promise.race([gLive.exited, sleep(6000).then(() => null)]);
      const delayMs = tLaunch - tReady;
      const env = launchedReq?.env ?? [];
      // Quickshell 0.3.2 sends cancel_session automatically after auth_error while already Inactive,
      // then logs this single message when the spec-compliant daemon replies {"type":"success"}.
      const bad = gLive.badLogs([/quickshell\.service\.greetd: Received unexpected greetd response "\{\\"type\\":\\"success\\"\}"/]);
      writeFileSync(join(OUT, "greeter-live.qs.log"), gLive.logText ?? "");
      const hasUserCreate = events.some((e) => e.type === "create_session" && e.username === "harsh");
      const leakedSecret = /"response":"(wrong|good)"/.test(gLive.logText) || gLive.logText.includes("good");
      check("greeter live: waits for brut transition before Greetd.launch(), passes user+env, and hides secrets",
        ex !== null && ex.code === 0 && hasUserCreate && !leakedSecret
        && tReady > 0 && tLaunch > 0 && delayMs >= 120 && delayMs <= 450
        && Array.isArray(launchedReq?.cmd) && launchedReq.cmd.length > 0
        && env.includes("XDG_SESSION_TYPE=wayland") && env.some((e) => e.startsWith("XDG_SESSION_DESKTOP="))
        && bad.length === 0,
        `ex=${JSON.stringify(ex)} delayMs=${delayMs} hasUser=${hasUserCreate} leaked=${leakedSecret} req=${JSON.stringify(launchedReq)} warn=${JSON.stringify(bad.slice(0, 3))}`);
    } finally {
      try { gLive.proc.kill("SIGKILL"); } catch { /* gone */ }
    }

    // 3c. Fallback end-to-end login with mock GREETD_SOCK.
    events.length = 0; tReady = 0; tLaunch = 0; launchedReq = null;
    const gFbLive = spawnGreeter("greeter-fb-live", { GREETD_SOCK: sockPath, SHELLF_GREETER_SKIN: "fallback", SHELLF_GREETER_TEST: "1" });
    try {
      const r = await gFbLive.until((d) => d.available === true && d.fallback === true && d.sessions.length > 0, 8000);
      if (r.ms !== null) gFbLive.call("submitTest", "harsh", "good");
      const ex = await Promise.race([gFbLive.exited, sleep(6000).then(() => null)]);
      const bad = gFbLive.badLogs();
      writeFileSync(join(OUT, "greeter-fb-live.qs.log"), gFbLive.logText ?? "");
      check("greeter fallback live: authenticates and launches session cleanly via mock GREETD_SOCK",
        r.ms !== null && ex !== null && ex.code === 0 && Array.isArray(launchedReq?.cmd) && launchedReq.cmd.length > 0 && bad.length === 0,
        JSON.stringify({ ready: r.ms !== null, ex, req: launchedReq, warn: bad.slice(0, 3) }));
    } finally {
      try { gFbLive.proc.kill("SIGKILL"); } catch { /* gone */ }
    }
  } finally {
    await new Promise((resolve) => srv.close(resolve));
    try { rmSync(sockPath, { force: true }); } catch { /* none */ }
  }
}
