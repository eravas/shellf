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
