import { test } from "node:test";
import assert from "node:assert/strict";
import { derive, validate } from "../../contract/tray.mjs";
import { LEVELS } from "../../contract/shape.mjs";

function shape(c) {
  assert.equal(typeof c.state, "string");
  assert.ok(LEVELS.includes(c.level), `level ${c.level}`);
  assert.ok(c.label.length > 0, "label is never blank");
  assert.equal(typeof c.detail.error, "string");
  assert.ok(Array.isArray(c.detail.items));
  assert.ok(Array.isArray(c.actions));
  return c;
}
const item = (over = {}) => Object.assign(
  { key: "a#1", id: "a", title: "A", status: "active", icon: "image://icon/a", tooltip: "", hasMenu: true, onlyMenu: false }, over);
const ready = (items) => ({ status: "ready", items });

test("tray: loading, error, empty", () => {
  assert.equal(shape(derive(null)).state, "loading");
  assert.equal(shape(derive({ status: "loading", items: [] })).state, "loading");
  const e = shape(derive({ status: "error", error: "no StatusNotifierWatcher", items: [] }));
  assert.equal(e.state, "error");
  assert.match(e.detail.error, /StatusNotifierWatcher/);
  assert.ok(e.actions.every((a) => !a.enabled), "no item, nothing enabled");
  const empty = shape(derive(ready([])));
  assert.equal(empty.state, "empty");
  assert.equal(empty.level, "normal");
  assert.deepEqual(empty.actions, []);
});

test("tray: items, count label, attention raises the level", () => {
  const c = shape(derive(ready([item(), item({ key: "b#1", id: "b" })])));
  assert.equal(c.state, "ok");
  assert.equal(c.label, "2");
  assert.equal(c.level, "normal");
  assert.equal(c.detail.items.length, 2);
  assert.equal(shape(derive(ready([item({ status: "needsAttention" })]))).level, "notice");
});

test("tray: menu action enabled only if some item has a menu", () => {
  const en = (c, id) => c.actions.find((a) => a.id === id).enabled;
  const c = derive(ready([item({ hasMenu: false })]));
  assert.equal(en(c, "activate"), true);
  assert.equal(en(c, "menu"), false);
  assert.equal(en(derive(ready([item()])), "menu"), true);
});

test("tray: validate", () => {
  const c = derive(ready([item(), item({ key: "n#1", id: "n", hasMenu: false })]));
  assert.equal(validate(c, "activate", { key: "a#1" }), "");
  assert.match(validate(c, "explode", { key: "a#1" }), /no action/);
  assert.match(validate(c, "activate", { key: "zz#1" }), /no tray item/);
  assert.match(validate(c, "activate", undefined), /no tray item/);
  assert.equal(validate(c, "scroll", { key: "a#1", delta: 120 }), "");
  assert.match(validate(c, "scroll", { key: "a#1" }), /delta/);
  assert.equal(validate(c, "menu", { key: "a#1", window: {}, x: 1, y: 2 }), "");
  assert.match(validate(c, "menu", { key: "n#1", window: {}, x: 1, y: 2 }), /no menu/);
  assert.match(validate(c, "menu", { key: "a#1", x: 1, y: 2 }), /window/);
  assert.match(validate(derive(ready([])), "activate", { key: "a#1" }), /no action/);
});
