import { test } from "node:test";
import assert from "node:assert/strict";
import { toFile, fromFile, dropDuplicates, keep, VERSION } from "../../model/history.mjs";
import { derive } from "../../contract/notifications.mjs";

const NOW = Date.parse("2026-12-03T12:00:00Z");
const DAY = 24 * 3600 * 1000;
const cfg = { savedMax: 3, savedDays: 7 };
const item = (id, o = {}) => Object.assign({ id, app: "App", summary: `s${id}`, bodyRich: "<b>hi</b> &amp; you", bodyText: "hi & you",
  urgency: "normal", icon: "dialog-information", image: "", actions: [{ id: "default", label: "open" }], resident: false,
  time: NOW - id * 1000, popup: false, transient: false }, o);

test("toFile: newest first, capped by count and age, transient left out, no actions/popup", () => {
  const items = [item(1), item(2, { transient: true }), item(3, { popup: true }), item(4), item(5), item(6, { time: NOW - 8 * DAY })];
  const f = JSON.parse(toFile(items, NOW, cfg));
  assert.equal(f.version, VERSION);
  assert.deepEqual(f.items.map((x) => x.summary), ["s1", "s3", "s4"]);
  assert.ok(f.items.every((x) => !("actions" in x) && !("popup" in x)));
  assert.equal(f.items[0].bodyRich, "<b>hi</b> &amp; you");   // stored sanitized, as shown
  assert.equal(f.items[0].sid, 1);
});

test("toFile: savedMax 0 = don't save; image:// isn't kept, a file path is", () => {
  assert.equal(toFile([item(1)], NOW, { savedMax: 0, savedDays: 7 }), null);
  const f = JSON.parse(toFile([item(1, { image: "image://qsimage/x" }), item(2, { image: "/tmp/a.png" })], NOW, cfg));
  assert.deepEqual(f.items.map((x) => x.image), ["", "/tmp/a.png"]);
});

test("round trip: restored entries are plain, negative ids, no actions, never popups", () => {
  const r = fromFile(toFile([item(1), item(2)], NOW, cfg), NOW, cfg);
  assert.equal(r.error, "");
  assert.deepEqual(r.items.map((x) => [x.id, x.summary, x.restored, x.actions.length, x.popup]), [[-1, "s1", true, 0, false], [-2, "s2", true, 0, false]]);
  assert.equal(r.items[0].bodyRich, "<b>hi</b> &amp; you");
  assert.equal(r.items[0].bodyText, "hi & you");
});

test("fromFile: a hand-edited body is sanitized again; caps apply on load too", () => {
  const text = JSON.stringify({ version: 1, savedAt: NOW, items: [
    { app: "x", summary: "evil", bodyRich: "<a href='http://x'>link</a><img src=x><font color=red>big</font>", time: NOW - 1000 },
    { app: "x", summary: "old", bodyRich: "", time: NOW - 30 * DAY },
    { app: "x", summary: "bad time", bodyRich: "", time: "yesterday" },
    null,
  ] });
  const r = fromFile(text, NOW, cfg);
  assert.equal(r.error, "");
  assert.deepEqual(r.items.map((x) => x.summary), ["evil"]);
  assert.equal(r.items[0].bodyRich, "linkbig");
});

test("fromFile: no file is fine; corrupt or foreign files are errors (the caller moves them aside)", () => {
  assert.deepEqual(fromFile("", NOW, cfg), { items: [], error: "" });
  for (const bad of ["{not json", "[]", "42", JSON.stringify({ version: 2, items: [] }), JSON.stringify({ version: 1 })]) {
    const r = fromFile(bad, NOW, cfg);
    assert.ok(r.error !== "", bad);
    assert.deepEqual(r.items, []);
  }
});

test("dropDuplicates: a restored copy of a notification still tracked (live reload) shows once", () => {
  const restored = fromFile(toFile([item(1), item(2)], NOW, cfg), NOW, cfg).items;
  const live = [Object.assign(item(1), { time: NOW + 5000 })];   // kept by the reload, new time
  assert.deepEqual(dropDuplicates(restored, live).map((x) => x.summary), ["s2"]);
});

test("keep: one the server is about to drop stays, once, with an id of its own and no actions", () => {
  const saved = fromFile(toFile([item(1), item(2)], NOW, cfg), NOW, cfg).items;
  const n = Object.assign(item(7), { actions: [{ id: "yes", label: "Yes" }] });
  const r = keep(saved, n);
  assert.deepEqual([r.length, r[0].summary, r[0].actions, r[0].popup], [3, "s7", [], false]);
  assert.equal(new Set(r.map((x) => x.id)).size, 3);
  assert.deepEqual(dropDuplicates(r, [n]).map((x) => x.id), saved.map((x) => x.id));   // hidden while the server has it
  assert.equal(keep(r, n), r);                                                          // a resident one, run twice
  assert.equal(keep(r, Object.assign(item(8), { transient: true })), r);
});

test("contract: restored items only take dismiss; a store error raises the level to notice", () => {
  const restored = fromFile(toFile([item(1)], NOW, cfg), NOW, cfg).items;
  const c = derive({ status: "ready", items: restored, dnd: false, live: true, storeError: "" }, { popupsMax: 4 });
  assert.deepEqual(c.actions.filter((a) => a.arg?.id === -1).map((a) => a.id), ["dismiss"]);
  assert.deepEqual(c.detail.popups, []);
  const e = derive({ status: "ready", items: [], dnd: false, live: true, storeError: "moved aside" }, { popupsMax: 4 });
  assert.equal(e.level, "notice");
  assert.equal(e.detail.storeError, "moved aside");
});
