// What every spec stands on: the test context (t.test, t.shell), small process helpers, results.
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

export const REPO = process.env.REPO;
export const OUT = process.env.OUT;
mkdirSync(OUT, { recursive: true });

export const log = (s) => process.stdout.write(s + "\n");
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const sh = (cmd, args = [], timeout = 8000, env = process.env) =>
  execFileSync(cmd, args, { timeout, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 26 });
export const readText = (file) => { try { return readFileSync(file, "utf8"); } catch { return ""; } };
export const readJson = (file) => { try { return JSON.parse(readFileSync(file, "utf8")); } catch { return null; } };
export const jsonLines = (file) => readText(file).split("\n").filter(Boolean).map((l) => JSON.parse(l));
export const brief = (v, n = 400) => { const s = typeof v === "string" ? v : JSON.stringify(v); return (s ?? String(v)).slice(0, n); };

export class Failure extends Error {}
// The one assertion: `ok(condition, "what should hold", what was found)`.
export function ok(cond, what, got) {
  if (!cond) throw new Failure(got === undefined ? what : `${what}; got ${brief(got)}`);
}
export function same(got, want, what) {
  ok(JSON.stringify(got) === JSON.stringify(want), `${what}: want ${brief(want)}`, got);
}
// Waits for something outside the shell (a stub's log, a fake's event). Returns its truthy value.
export async function eventually(what, fn, ms = 5000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() > end) throw new Failure(`${what} (not within ${ms} ms)`);
    await sleep(50);
  }
}

// Processes started with `name=value` in their environment, the kernel's view.
export function processesWith(name, value) {
  const want = `${name}=${value}`, out = [];
  for (const pid of readdirSync("/proc").filter((p) => /^\d+$/.test(p))) {
    const env = readText(`/proc/${pid}/environ`);
    if (env && env.split("\0").includes(want)) out.push({ pid: Number(pid), cmd: readText(`/proc/${pid}/cmdline`).split("\0").join(" ").trim() });
  }
  return out;
}

export const results = [];
export const current = { test: "" };
export const onFail = [];       // evidence collectors: (name) => void
export const beforeTest = [];   // put shared state back: async () => void

function report(name, error) {
  results.push({ name, ok: !error, error: error ? error.message : "" });
  if (!error) { log(`ok   ${name}`); return; }
  log(`FAIL ${name}\n       ${error.message.replace(/\n/g, "\n       ")}`);
  if (!(error instanceof Failure)) log((error.stack ?? "").split("\n").slice(1, 4).join("\n"));
  for (const f of onFail) { try { f(name.replace(/[^A-Za-z0-9]+/g, "-").slice(0, 80)); } catch { /* evidence only */ } }
}
export const t = {
  // One behaviour. A failure ends this test, not the ones after it.
  async test(name, fn) {
    current.test = name;
    try {
      for (const f of beforeTest) await f();
      await fn();
      report(name, null);
    } catch (e) { report(name, e); }
    current.test = "";
  },
  skip(name, why) { results.push({ name, ok: true, skipped: why }); log(`skip ${name}: ${why}`); },
};
export const saveResults = (extra = {}) => writeFileSync(join(OUT, "results.json"), JSON.stringify(Object.assign({ results }, extra), null, 1));
