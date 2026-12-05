// model/lib/scoped-launch.sh's session-variable forwarding (Stage 10e), in a sandbox: a stub
// busctl stands for the user manager, a stub systemd-run runs the program in place, and the
// program records what it got. No real scope, no real user manager.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const SCRIPT = new URL("../../model/lib/scoped-launch.sh", import.meta.url).pathname;

function run(ownEnv, managerLine) {
  const dir = mkdtempSync(join(tmpdir(), "shellf-scoped-"));
  const bin = join(dir, "bin"); mkdirSync(bin);
  const w = (n, body) => writeFileSync(join(bin, n), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  w("busctl", managerLine === null ? "exit 1" : `echo "calls" >> ${dir}/busctl.calls; printf '%s\\n' '${managerLine}'`);
  w("systemd-run", 'while [ "$1" != -- ]; do shift; done; shift; exec "$@"');
  w("record", `{ for v in WAYLAND_DISPLAY DISPLAY XDG_CURRENT_DESKTOP XDG_SESSION_TYPE XDG_SESSION_DESKTOP; do eval "echo $v=\\$$v"; done; } > ${dir}/got`);
  const env = { PATH: `${bin}:/usr/bin:/bin`, XDG_RUNTIME_DIR: dir, HOME: dir };
  Object.assign(env, ownEnv);
  const r = spawnSync("sh", [SCRIPT, "app-test", "-", "record"], { env, encoding: "utf8", timeout: 10000 });
  let got = "", calls = 0;
  try { got = readFileSync(join(dir, "got"), "utf8"); } catch { /* not run */ }
  try { calls = readFileSync(join(dir, "busctl.calls"), "utf8").trim().split("\n").length; } catch { /* none */ }
  rmSync(dir, { recursive: true, force: true });
  return { code: r.status, err: r.stderr, got: Object.fromEntries(got.trim().split("\n").filter(Boolean).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)])), calls };
}

const ALL = { WAYLAND_DISPLAY: "wayland-1", DISPLAY: ":0", XDG_CURRENT_DESKTOP: "Hyprland", XDG_SESSION_TYPE: "wayland", XDG_SESSION_DESKTOP: "Hyprland" };

test("everything set in shellf's environment: launched as is, the manager isn't asked", () => {
  const r = run(ALL, 'as 1 "XDG_SESSION_TYPE=tty"');
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(r.got, ALL);
  assert.equal(r.calls, 0);
});

test("missing ones come from the user manager; ones shellf has are never replaced", () => {
  const own = { WAYLAND_DISPLAY: "wayland-1", XDG_CURRENT_DESKTOP: "Hyprland" };
  const r = run(own, 'as 4 "XDG_SESSION_TYPE=wayland" "XDG_SESSION_DESKTOP=Hyprland" "DISPLAY=:0" "WAYLAND_DISPLAY=wayland-9"');
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(r.got, Object.assign({}, ALL, { WAYLAND_DISPLAY: "wayland-1" }));
  assert.equal(r.calls, 1);
});

test("the manager lacks it too, or can't be read: launched anyway, the variable stays unset", () => {
  const own = { WAYLAND_DISPLAY: "wayland-1" };
  assert.equal(run(own, 'as 1 "DISPLAY=:0"').got.XDG_SESSION_TYPE, "");
  const r = run(own, null);
  assert.equal(r.code, 0, r.err);
  assert.equal(r.got.XDG_SESSION_TYPE, "");
  assert.equal(r.got.WAYLAND_DISPLAY, "wayland-1");
});
