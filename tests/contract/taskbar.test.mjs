import { test } from "node:test";
import assert from "node:assert/strict";
import { derive, validate } from "../../contract/taskbar.mjs";

const item = (o) => Object.assign({
  key: "kitty#1", appId: "kitty", title: "shell", activated: true,
  minimized: false, maximized: false, fullscreen: false, icon: "", screens: ["eDP-1"],
}, o);

test("taskbar derive: loading, error, empty, and ready states", () => {
  assert.equal(derive({ status: "loading" }).state, "loading");
  assert.deepEqual(derive({ status: "loading" }).actions, []);

  const err = derive({ status: "error", error: "broken", items: [] });
  assert.equal(err.state, "error");
  assert.equal(err.detail.error, "broken");
  assert.ok(err.actions.every((a) => a.hidden === true && a.enabled === false));

  const empty = derive({ status: "ready", items: [] });
  assert.equal(empty.state, "empty");
  assert.equal(empty.label, "0");

  const ok = derive({ status: "ready", items: [item({}), item({ key: "foot#1", appId: "foot", activated: false, minimized: true })] });
  assert.equal(ok.state, "ok");
  assert.equal(ok.label, "2");
  assert.equal(ok.detail.items.length, 2);
  assert.deepEqual(ok.actions.map((a) => a.id), ["activate", "close"]);
  assert.ok(ok.actions.every((a) => a.hidden === true && a.enabled === true));
});

test("taskbar validate: requires enabled action and known key", () => {
  const c = derive({ status: "ready", items: [item({})] });
  assert.equal(validate(c, "activate", { key: "kitty#1" }), "");
  assert.equal(validate(c, "close", { key: "kitty#1" }), "");
  assert.match(validate(c, "minimize", { key: "kitty#1" }), /no action/);
  assert.match(validate(c, "activate", { key: "nope#1" }), /no taskbar item/);
  assert.match(validate(c, "activate", null), /no taskbar item/);
  assert.match(validate(c, "activate", ["kitty#1"]), /no taskbar item/);
  assert.match(validate(c, "activate", { key: 42 }), /no taskbar item/);

  const empty = derive({ status: "ready", items: [] });
  assert.match(validate(empty, "activate", { key: "kitty#1" }), /no action/);
  const err = derive({ status: "error", error: "x", items: [] });
  assert.match(validate(err, "activate", { key: "kitty#1" }), /disabled/);
});
