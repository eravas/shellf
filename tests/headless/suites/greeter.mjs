// Headless suite: greeter.mjs
import { spawn } from "node:child_process";
import { writeFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { REPO, OUT, sleep, sh, QS, STUBS, check, shot, waitFor, ipc } from "../lib/harness.mjs";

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
