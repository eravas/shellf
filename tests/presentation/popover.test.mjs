import { test } from "node:test";
import assert from "node:assert/strict";
import { rows, actionsKey, focusAfter, reasons, fitHeight, place, anchorRect } from "../../presentation/common/popover.mjs";

const a = (id, o = {}) => Object.assign({ id, label: id, enabled: true }, o);

test("rows: unsectioned first, then each section's header and its buttons; hidden dropped", () => {
  const acts = [a("dnd"), a("open", { section: "n1" }), a("scan", { hidden: true }), a("x", { section: "n2" }), a("orphan", { section: "gone" })];
  const secs = [{ key: "n1", title: "One" }, { key: "n2", title: "Two" }, { key: "empty", title: "Nothing" }];
  const r = rows(acts, secs);
  assert.deepEqual(r.map((x) => x.action ? x.action.id : `[${x.head.key}]`), ["dnd", "orphan", "[n1]", "open", "[n2]", "x"]);
  assert.deepEqual(rows(null, null), []);
});

test("actionsKey: changes with ids and args, not with labels or enabled", () => {
  const k1 = actionsKey(rows([a("step", { arg: { delta: 5 } }), a("mute")], []));
  assert.equal(actionsKey(rows([a("step", { arg: { delta: 5 }, label: "+5 (73%)" }), a("mute", { enabled: false })], [])), k1);
  assert.notEqual(actionsKey(rows([a("step", { arg: { delta: -5 } }), a("mute")], [])), k1);
});

test("focusAfter: kept on the same list, back to the first enabled when it changes (power confirm)", () => {
  const before = rows([a("lock"), a("suspend"), a("logout"), a("reboot"), a("poweroff")], []);
  assert.equal(focusAfter(before, true, 4), 4);                 // a relabel: stays
  const confirm = rows([a("cancel", { role: "dismiss" }), a("confirm")], []);
  assert.equal(focusAfter(confirm, actionsKey(confirm) === actionsKey(before), 4), 0);   // → cancel
  // The focused button became disabled: the first enabled one.
  const dis = rows([a("one"), a("two", { enabled: false })], []);
  assert.equal(focusAfter(dis, true, 1), 0);
  // Section headers and disabled buttons are skipped; nothing focusable → -1.
  const sec = rows([a("x", { section: "s", enabled: false }), a("y", { section: "s" })], [{ key: "s", title: "S" }]);
  assert.equal(focusAfter(sec, false, 0), 2);
  assert.equal(focusAfter(rows([a("x", { enabled: false })], []), false, 0), -1);
  assert.equal(focusAfter([], true, 3), -1);
});

test("reasons: each once, at most three, never 'current' or a hidden action's", () => {
  const acts = [a("a", { enabled: false, reason: "busy" }), a("b", { enabled: false, reason: "busy" }), a("c", { enabled: false, reason: "current" }),
    a("d", { enabled: false, reason: "r2" }), a("e", { enabled: false, reason: "r3" }), a("f", { enabled: false, reason: "r4" }),
    a("h", { enabled: false, hidden: true, reason: "hid" }), a("g", { reason: "enabled ones don't count" })];
  assert.deepEqual(reasons(acts), ["busy", "r2", "r3"]);
  assert.deepEqual(reasons(undefined), []);
});

test("fitHeight: content plus padding, capped by the output (beside keeps a margin)", () => {
  assert.equal(fitHeight("beside", 200, 8, 720), 216);
  assert.equal(fitHeight("beside", 2000, 8, 720), 704);
  assert.equal(fitHeight("expandFromAnchor", 200, 8, 720), 216);
  assert.equal(fitHeight("expandFromAnchor", 2000, 8, 720), 720);
});

test("place: anchor top, clamped to the output; the side margin by mode", () => {
  const at = (y) => ({ x: 0, y, width: 56, height: 40 });
  assert.deepEqual(place("beside", at(100), 300, 720, 6), { top: 100, side: 6 });
  assert.deepEqual(place("expandFromAnchor", at(100), 300, 720, 6), { top: 100, side: 0 });
  assert.deepEqual(place("expandFromAnchor", at(600), 300, 720, 6), { top: 420, side: 0 });   // bottom clamp
  assert.deepEqual(place("expandFromAnchor", at(-5), 300, 720, 6), { top: 0, side: 0 });
  assert.deepEqual(place("expandFromAnchor", at(400), 720, 720, 0), { top: 0, side: 0 });    // full height
  assert.deepEqual(place("beside", at(400), 900, 720, 0), { top: 0, side: 0 });              // taller: top
  assert.deepEqual(place("beside", null, 300, 720, 0), { top: 0, side: 0 });
});

test("anchorRect: output coordinates on either edge; hidden items anchor at the column top", () => {
  const item = { x: 0, y: 120, width: 56, height: 30, visible: true };
  assert.deepEqual(anchorRect("left", 1280, 56, item, 4), { x: 0, y: 120, width: 56, height: 30 });
  assert.deepEqual(anchorRect("right", 1280, 56, item, 4), { x: 1224, y: 120, width: 56, height: 30 });
  assert.deepEqual(anchorRect("right", 1280, 56, Object.assign({}, item, { visible: false }), 4), { x: 1224, y: 4, width: 56, height: 0 });
  assert.deepEqual(anchorRect("left", 1280, 56, null, 6), { x: 0, y: 6, width: 56, height: 0 });
});
