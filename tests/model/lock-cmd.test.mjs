// scripts/lock-cmd's wait for a confirmed lock (Stage 10e), with a fake marker source: a stub
// `qs` answers the lock request, and the test writes the marker ("locking", then "locked")
// when it chooses. The real script, sh and timing; no shellf, no compositor.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync, mkdirSync, chmodSync, renameSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const LOCK_CMD = join(dirname(fileURLToPath(import.meta.url)), "../../scripts/lock-cmd");

function sandbox(reply) {
  const dir = mkdtempSync(join(tmpdir(), "shellf-lockcmd-"));
  const bin = join(dir, "bin"), run = join(dir, "run");
  mkdirSync(bin); mkdirSync(run);
  // qs ipc … call shellf lock → the reply (none: no answer, exit 1).
  writeFileSync(join(bin, "qs"), reply === null ? "#!/bin/sh\nexit 1\n" : `#!/bin/sh\necho '${reply}'\n`);
  chmodSync(join(bin, "qs"), 0o755);
  const marker = (text) => { writeFileSync(join(run, "locked.tmp"), `${text}\n`); renameSync(join(run, "locked.tmp"), join(run, "locked")); };
  return { dir, run, marker, env: Object.assign({}, process.env, { PATH: `${bin}:${process.env.PATH}`, SHELLF_RUNTIME_DIR: run, SHELLF_LIVE: dir }) };
}

function lockCmd(sb, extraEnv = {}) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const p = spawn("sh", [LOCK_CMD], { env: Object.assign({}, sb.env, extraEnv) });
    let err = "";
    p.stderr.on("data", (d) => { err += d; });
    p.on("exit", (code) => resolve({ code, ms: Date.now() - t0, err }));
  });
}

test("confirmed: exits 0 soon after the marker turns 'locked', not before", async () => {
  const sb = sandbox("locking");
  sb.marker("locking");
  const pending = lockCmd(sb);
  setTimeout(() => sb.marker("locked"), 600);
  const r = await pending;
  assert.equal(r.code, 0);
  assert.ok(r.ms >= 550 && r.ms < 2000, `returned after ${r.ms} ms`);
  rmSync(sb.dir, { recursive: true });
});

test("already locked and confirmed: exits 0 at once", async () => {
  const sb = sandbox("already");
  sb.marker("locked");
  const r = await lockCmd(sb);
  assert.equal(r.code, 0);
  assert.ok(r.ms < 1000, `${r.ms} ms`);
  rmSync(sb.dir, { recursive: true });
});

test("never confirmed: exits 1 after the bounded wait, with a log line", async () => {
  const sb = sandbox("locking");
  sb.marker("locking");
  const r = await lockCmd(sb, { SHELLF_LOCK_TIMEOUT_MS: "700" });
  assert.equal(r.code, 1);
  assert.ok(r.ms >= 650 && r.ms < 2500, `gave up after ${r.ms} ms`);
  assert.match(r.err, /not confirmed within 700 ms/);
  rmSync(sb.dir, { recursive: true });
});

test("no marker at all: the same bounded failure (default wait is 2 s)", async () => {
  const sb = sandbox("locking");
  const r = await lockCmd(sb);
  assert.equal(r.code, 1);
  assert.ok(r.ms >= 1900 && r.ms < 4000, `gave up after ${r.ms} ms`);
  rmSync(sb.dir, { recursive: true });
});

test("refused or no answer: exits 1 at once, says why", async () => {
  for (const reply of ["refused: PAM service login not readable", null]) {
    const sb = sandbox(reply);
    sb.marker("locked");   // a stale marker must not count when shellf didn't take the lock
    const r = await lockCmd(sb);
    assert.equal(r.code, 1);
    assert.ok(r.ms < 1500, `${r.ms} ms`);
    assert.match(r.err, /did not take the lock/);
    rmSync(sb.dir, { recursive: true });
  }
});

test("a bad SHELLF_LOCK_TIMEOUT_MS falls back to 2000 and says so", async () => {
  const sb = sandbox("locking");
  sb.marker("locked");
  const r = await lockCmd(sb, { SHELLF_LOCK_TIMEOUT_MS: "3s" });
  assert.equal(r.code, 0);
  assert.match(r.err, /not a number of ms/);
  assert.match(r.err, /using 2000/);
  rmSync(sb.dir, { recursive: true });
});

test("hung qs: bounded by lock-cmd's 1 s IPC timeout, exits 1", async () => {
  const sb = sandbox("locking");
  writeFileSync(join(sb.dir, "bin/qs"), "#!/bin/sh\nsleep 10\n");
  chmodSync(join(sb.dir, "bin/qs"), 0o755);
  const r = await lockCmd(sb);
  assert.equal(r.code, 1);
  assert.ok(r.ms >= 900 && r.ms < 2500, `hung qs returned after ${r.ms} ms`);
  rmSync(sb.dir, { recursive: true });
});
