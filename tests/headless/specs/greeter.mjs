// The login screen against a mock greetd. With a real socket its IPC must refuse everything, so
// logging in is typed, as a person would.
import { createServer } from "node:net";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { REPO, OUT, QS, ok, same, sh, sleep, key, type, child, eventually, picture, screen } from "../lib/spec.mjs";
import { stubPath } from "../lib/shell.mjs";

const PASSWORDS = { wrong: "wrong-pass-xyz", right: "correct-horse" };
const FINE = [/built against Qt/, /register with host portal/, /Cannot open: .*wallpaper\.png/, /Failed to connect pipewire context/,
  // Quickshell 0.3.2 cancels the session itself after auth_error, then logs greetd's answer to that.
  /Received unexpected greetd response "\{\\"type\\":\\"success\\"\}"/];

// greetd's side of the protocol: length-prefixed JSON.
async function mockGreetd() {
  const path = join(OUT, "greetd.sock");
  rmSync(path, { force: true });
  const got = [];
  const answer = (m) => (m.type === "create_session" ? { type: "auth_message", auth_message_type: "secret", auth_message: "Password: " }
    : m.type === "post_auth_message_response" && m.response !== PASSWORDS.right ? { type: "error", error_type: "auth_error", description: "Bad password" } : { type: "success" });
  const srv = createServer((conn) => {
    let buf = Buffer.alloc(0);
    conn.on("error", () => { /* the greeter left */ });
    conn.on("data", (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      while (buf.length >= 4 && buf.length >= 4 + buf.readUInt32LE(0)) {
        const n = buf.readUInt32LE(0), m = JSON.parse(buf.subarray(4, 4 + n).toString("utf8"));
        buf = buf.subarray(4 + n);
        got.push(Object.assign({ at: Date.now() }, m));
        const body = Buffer.from(JSON.stringify(answer(m))), head = Buffer.alloc(4);
        head.writeUInt32LE(body.length, 0);
        conn.write(Buffer.concat([head, body]));
      }
    });
  });
  await new Promise((r) => srv.listen(path, r));
  return { path, got, of: (type_) => got.filter((m) => m.type === type_), clear: () => { got.length = 0; }, close: () => srv.close() };
}

function greeter(env) {
  const full = Object.assign({}, process.env, { SHELLF_DRY_RUN: "1", PIPEWIRE_REMOTE: join(OUT, "no-pipewire"), PATH: stubPath() }, env);
  if (!("GREETD_SOCK" in env)) delete full.GREETD_SOCK;
  const p = child(QS, ["-n", "--no-color", "-p", join(REPO, "greeter.qml")], { env: full });
  p.call = (...a) => sh("qs", ["ipc", "--pid", String(p.pid), "call", "greeter", ...a]).trim();
  p.status = () => { try { return JSON.parse(p.call("status")); } catch { return null; } };
  p.clean = () => {
    const bad = p.text.split("\n").filter((l) => /\b(WARN|ERROR|CRIT)\b/.test(l) && !FINE.some((re) => re.test(l)));
    ok(bad.length === 0, "no unexpected warnings", bad.slice(0, 3));
    for (const w of Object.values(PASSWORDS)) ok(!p.text.includes(w), "no password in the log");
  };
  p.connected = () => eventually("connected to greetd", () => /Connected to greetd socket/.test(p.text) && /Configuration Loaded/.test(p.text), 12000);
  return p;
}
// Something is drawn: the screen isn't one flat colour.
const drawn = () => { const s = screen(), pic = picture(); return new Set(Array.from({ length: 400 }, (_, i) => pic.at({ x: ((i % 20) + 0.5) * s.width / 20, y: (Math.floor(i / 20) + 0.5) * s.height / 20 }))).size > 1; };

export default async function (t) {
  for (const [name, env] of [["the greeter", {}], ["the fallback view", { SHELLF_GREETER_FALLBACK: "1" }]]) {
    const fallback = "SHELLF_GREETER_FALLBACK" in env;
    await t.test(`${name}, without greetd, previews: users, sessions, both schemes, quits`, async () => {
      const g = greeter(env);
      const st = await eventually("it answers", () => { const x = g.status(); return x && x.sessions.length > 0 && x.users.length > 0 && x; }, 12000);
      same([st.available, st.fallback], [false, fallback], "available, fallback");
      await eventually("it draws", drawn);
      ok(g.call("setScheme", "dark") === "ok", "dark");
      await eventually("dark", () => g.status().scheme === "dark");
      g.call("quit");
      ok(await Promise.race([g.gone, sleep(5000).then(() => "still running")]) === 0, "exits 0");
      g.clean();
    });
  }

  const greetd = await mockGreetd();
  for (const flag of [undefined, "1"]) {
    await t.test(`with greetd live its IPC refuses everything${flag ? ", test flag or not" : ""}`, async () => {
      greetd.clear();
      const g = greeter(Object.assign({ GREETD_SOCK: greetd.path }, flag ? { SHELLF_GREETER_TEST: flag } : {}));
      await g.connected();
      await sleep(500);
      same([g.call("status"), g.call("quit"), g.call("submitTest", "nobody", PASSWORDS.right), g.call("setScheme", "dark")], Array(4).fill("refused"), "answers");
      ok(greetd.got.length === 0 && g.exitCode === null, "greetd heard nothing, the greeter is up");
      g.kill();
      await g.gone;
      g.clean();
    });
  }
  for (const [name, env] of [["the greeter", {}], ["the fallback view", { SHELLF_GREETER_FALLBACK: "1" }]]) {
    await t.test(`${name}: a wrong password starts nothing; the right one starts the session, after the screen has closed`, async () => {
      greetd.clear();
      const g = greeter(Object.assign({ GREETD_SOCK: greetd.path }, env));
      await g.connected();
      await sleep(1500);
      const login = async (password) => { await type(password); await key("Return"); await eventually("the password reaches greetd", () => greetd.of("post_auth_message_response").some((m) => m.response === password)); };
      await login(PASSWORDS.wrong);
      await sleep(1200);
      ok(greetd.of("start_session").length === 0 && g.exitCode === null, "no session, still up");
      await login(PASSWORDS.right);
      const accepted = greetd.of("post_auth_message_response").at(-1).at;
      const start = await eventually("the session starts", () => greetd.of("start_session")[0], 8000);
      ok(await Promise.race([g.gone, sleep(6000).then(() => "still running")]) === 0, "the greeter leaves with exit 0");
      ok(greetd.of("create_session").every((m) => m.username) && start.cmd.length > 0, "a user and a command", start.cmd);
      ok(start.env.includes("XDG_SESSION_TYPE=wayland") && start.env.some((e) => e.startsWith("XDG_SESSION_DESKTOP=")) && start.env.some((e) => e.startsWith("XDG_CURRENT_DESKTOP=")), "the session's variables", start.env);
      if (!("SHELLF_GREETER_FALLBACK" in env)) ok(start.at - accepted > 50, "not before its closing transition", start.at - accepted);
      g.clean();
    });
  }
  greetd.close();
}
