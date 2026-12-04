import { test } from "node:test";
import assert from "node:assert/strict";
import { missing, REQUIRED } from "../../model/sessionenv.mjs";

const env = (o) => (n) => o[n];

test("all three set: no notice", () => {
  assert.deepEqual(missing(env({ WAYLAND_DISPLAY: "wayland-1", XDG_SESSION_TYPE: "wayland", XDG_CURRENT_DESKTOP: "Hyprland" })), []);
});

test("one notice per missing variable, keyed 'session', naming it", () => {
  const r = missing(env({ WAYLAND_DISPLAY: "wayland-1", XDG_CURRENT_DESKTOP: "mango" }));
  assert.equal(r.length, 1);
  assert.equal(r[0].key, "session");
  assert.match(r[0].message, /^XDG_SESSION_TYPE is not set/);
});

test("empty counts as missing; nothing set → all three, in order", () => {
  const r = missing(env({ WAYLAND_DISPLAY: "" }));
  assert.deepEqual(r.map((x) => x.message.split(" ")[0]), REQUIRED);
});

// Stage 10e: re-reading the user manager's environment.
import { readFileSync } from "node:fs";
import { parseManagerEnv, status, missingHere, FORWARD } from "../../model/sessionenv.mjs";

test("parseManagerEnv: busctl's `as N \"K=V\" …`, escapes undone, = inside values kept", () => {
  const out = parseManagerEnv('as 4 "PATH=/usr/bin:/bin" "XDG_SESSION_TYPE=wayland" "Q=say \\"hi\\" a=b" "WAYLAND_DISPLAY=wayland-1"\n');
  assert.deepEqual(out, { PATH: "/usr/bin:/bin", XDG_SESSION_TYPE: "wayland", Q: 'say "hi" a=b', WAYLAND_DISPLAY: "wayland-1" });
  assert.deepEqual(parseManagerEnv(""), {});
});

test("status: a variable the manager has is recovered (no notice); one missing there too stays a notice", () => {
  const miss = missingHere(env({ WAYLAND_DISPLAY: "w" }));            // XDG_SESSION_TYPE, XDG_CURRENT_DESKTOP
  assert.deepEqual(miss, ["XDG_SESSION_TYPE", "XDG_CURRENT_DESKTOP"]);
  const s = status(miss, { XDG_SESSION_TYPE: "wayland" });
  assert.deepEqual(s.recovered, ["XDG_SESSION_TYPE"]);
  assert.deepEqual(s.notices.map((n) => n.message.split(" ")[0]), ["XDG_CURRENT_DESKTOP"]);
  // The manager couldn't be read: everything missing stays a notice.
  assert.equal(status(miss, null).notices.length, 2);
});

test("scoped-launch.sh forwards the same variables as FORWARD", () => {
  const sh = readFileSync(new URL("../../model/lib/scoped-launch.sh", import.meta.url), "utf8");
  const m = /^FORWARD="([^"]*)"$/m.exec(sh);
  assert.ok(m, "FORWARD line in scoped-launch.sh");
  assert.deepEqual(m[1].split(" "), FORWARD);
});
