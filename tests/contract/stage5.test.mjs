import { test } from "node:test";
import assert from "node:assert/strict";
import { validate as genericValidate } from "../../contract/shape.mjs";
import * as notifications from "../../contract/notifications.mjs";
import * as polkit from "../../contract/polkit.mjs";
import { sanitize, plain, icons } from "../../model/markup.mjs";
import { parseConfig } from "../../config/parse.mjs";

// ---- markup (model layer)
test("body markup keeps b/i/u, balanced, and escapes everything else", () => {
  assert.deepEqual(sanitize("plain"), { rich: "plain", text: "plain" });
  assert.equal(sanitize("<b>bold</b> and <i>it</i>").rich, "<b>bold</b> and <i>it</i>");
  assert.equal(sanitize("<b>unclosed").rich, "<b>unclosed</b>");
  assert.equal(sanitize("stray</b> close").rich, "stray close");
  assert.equal(sanitize("<b><i>x</b>").rich, "<b><i>x</i></b>"); // closes the inner one too
  assert.equal(sanitize("<B>caps</B>").rich, "<b>caps</b>");
});

test("links, images, scripts and unknown tags reduce to text", () => {
  const s = sanitize('see <a href="https://x">the page</a> <img src="/i.png" alt="pic"/> <script>alert(1)</script>');
  assert.equal(s.text, "see the page pic alert(1)");
  assert.ok(!/<a|<img|<script|href/.test(s.rich), s.rich);
  assert.equal(sanitize('<span style="color:red">red</span>').rich, "red");
});

test("text that isn't a tag stays literal; entities decode once, re-escape on output", () => {
  assert.deepEqual(sanitize("a < b > c"), { rich: "a &lt; b &gt; c", text: "a < b > c" });
  assert.deepEqual(sanitize("I <3 you"), { rich: "I &lt;3 you", text: "I <3 you" });
  assert.deepEqual(sanitize("Tom &amp; Jerry &lt;b&gt;"), { rich: "Tom &amp; Jerry &lt;b&gt;", text: "Tom & Jerry <b>" });
  assert.equal(sanitize("&#65;&#x42; &bogus; & alone").text, "AB &bogus; & alone");
  assert.equal(sanitize("<<b>x</b>").rich, "&lt;<b>x</b>");
});

test("newlines and <br> become line breaks; long bodies are capped", () => {
  assert.equal(sanitize("one\ntwo<br/>three").rich, "one<br>two<br>three");
  assert.equal(sanitize("x".repeat(5000)).text.length, 2000);
  assert.equal(sanitize(null).text, "");
});

test("summary is plain text on one line", () => {
  assert.equal(plain("a\n b\u0007c"), "a bc");
  assert.equal(plain("y".repeat(300)).length, 200);
});

test("icon fields: image wins, theme names and paths are told apart", () => {
  assert.deepEqual(icons("", "image://icon/dialog-information"), { icon: "dialog-information", image: "" });
  assert.deepEqual(icons("firefox", ""), { icon: "firefox", image: "" });
  assert.deepEqual(icons("/usr/share/pixmaps/x.png", ""), { icon: "", image: "file:///usr/share/pixmaps/x.png" });
  assert.deepEqual(icons("file:///tmp/a.png", ""), { icon: "", image: "file:///tmp/a.png" });
  assert.deepEqual(icons("firefox", "image://qsimage/1/2"), { icon: "firefox", image: "image://qsimage/1/2" });
  assert.deepEqual(icons("bad name/../x", "javascript:alert(1)"), { icon: "", image: "" });
});

// ---- notifications contract
const n = (id, o = {}) => Object.assign({ id, app: "app", summary: `s${id}`, bodyRich: "b", bodyText: "b",
  urgency: "normal", icon: "", image: "", actions: [], resident: false, time: id * 1000, popup: false }, o);
const ready = (items, o = {}) => Object.assign({ status: "ready", error: "", owner: "", dnd: false, items }, o);

test("notifications: shared states and the standby owner", () => {
  assert.equal(notifications.derive(null).state, "loading");
  assert.equal(notifications.derive({ status: "loading" }).state, "loading");
  assert.equal(notifications.derive({ status: "off" }).state, "off");
  const s = notifications.derive({ status: "standby", owner: "mako (pid 834)" });
  assert.equal(s.state, "unavailable");
  assert.match(s.detail.error, /owned by mako \(pid 834\); shellf takes it over/);
  assert.deepEqual(s.actions, []);
  const e = notifications.derive({ status: "error", error: "busctl: no session bus" });
  assert.equal(e.state, "error");
  assert.equal(e.detail.error, "busctl: no session bus");
});

test("notifications: external swaync mirror states and actions", () => {
  const ld = notifications.derive({ status: "loading", external: "swaync" });
  assert.equal(ld.state, "loading");
  assert.equal(ld.detail.external, "swaync");
  assert.equal(ld.detail.owner, "swaync");

  const un = notifications.derive({ status: "unavailable", external: "swaync", error: "swaync is not running" });
  assert.equal(un.state, "unavailable");
  assert.equal(un.detail.external, "swaync");
  assert.match(un.detail.error, /swaync is not running/);
  assert.deepEqual(un.actions, []);

  const ok = notifications.derive({ status: "ready", external: "swaync", count: 3, dnd: false, panelOpen: false });
  assert.equal(ok.state, "ok");
  assert.equal(ok.label, "3");
  assert.equal(ok.detail.external, "swaync");
  assert.equal(ok.detail.panelOpen, false);
  const closeClosed = ok.actions.find((a) => a.id === "closePanel");
  assert.equal(closeClosed.role, "dismiss");
  assert.equal(closeClosed.enabled, false);
  assert.equal(ok.actions.find((a) => a.id === "openPanel").enabled, true);
  assert.equal(ok.actions.find((a) => a.id === "clear").enabled, true);

  const openDnd = notifications.derive({ status: "ready", external: "swaync", count: 0, dnd: true, panelOpen: true });
  assert.equal(openDnd.state, "dnd");
  assert.equal(openDnd.label, "dnd");
  assert.equal(openDnd.detail.panelOpen, true);
  assert.equal(openDnd.actions.find((a) => a.id === "closePanel").enabled, true);
  assert.deepEqual(openDnd.actions.find((a) => a.id === "dnd").arg, { on: false });
  assert.equal(openDnd.actions.find((a) => a.id === "clear").enabled, false);
});

test("notifications: history newest first, label, level, popups capped", () => {
  const c = notifications.derive(ready([n(1, { popup: true }), n(3, { popup: true }), n(2, { popup: true }), n(4)]), { popupsMax: 2 });
  assert.equal(c.state, "ok");
  assert.equal(c.label, "4");
  assert.equal(c.level, "normal");
  assert.deepEqual(c.detail.items.map((x) => x.id), [4, 3, 2, 1]);
  assert.deepEqual(c.detail.popups, [3, 2]);
  assert.deepEqual(c.detail.sections.map((s) => s.key), ["n4", "n3", "n2", "n1"]);
  assert.equal(c.detail.sections[0].title, "app · s4");
  const crit = notifications.derive(ready([n(1, { urgency: "critical" })]));
  assert.equal(crit.level, "critical");
  assert.equal(crit.detail.sections[0].level, "critical");
});

test("notifications: dnd state and label; the toggle flips it", () => {
  const c = notifications.derive(ready([n(1)], { dnd: true }));
  assert.equal(c.state, "dnd");
  assert.equal(c.label, "dnd 1");
  assert.deepEqual(c.actions[0].arg, { on: false });
  assert.equal(notifications.derive(ready([], { dnd: true })).label, "dnd");
  assert.deepEqual(notifications.derive(ready([])).actions[0].arg, { on: true });
});

test("notifications: per-item actions are exact, sectioned, and pass the generic validate", () => {
  const c = notifications.derive(ready([n(7, { popup: true, actions: [{ id: "default", label: "" }, { id: "yes", label: "Yes" }] })]));
  const listed = c.actions.map((a) => `${a.id}${JSON.stringify(a.arg ?? {})}${a.hidden ? "h" : ""}`);
  assert.deepEqual(listed, ['dnd{"on":true}', "clear{}", 'invoke{"id":7,"action":"default"}', 'invoke{"id":7,"action":"yes"}',
    'dismiss{"id":7}', 'hide{"id":7}h']);
  assert.equal(c.actions[2].label, "open");
  assert.ok(c.actions.slice(2).every((a) => a.section === "n7"));
  assert.equal(genericValidate("notifications", c, "invoke", { id: 7, action: "yes" }), "");
  assert.match(genericValidate("notifications", c, "invoke", { id: 7, action: "no" }), /does not take/);
  assert.match(genericValidate("notifications", c, "dismiss", { id: 8 }), /does not take/);
  assert.match(genericValidate("notifications", notifications.derive(ready([])), "clear", {}), /disabled: no notifications/);
  // Not a popup: no hide.
  assert.ok(!notifications.derive(ready([n(7)])).actions.some((a) => a.id === "hide"));
});

// ---- polkit contract
const req = (o = {}) => ({ status: "ready", error: "", last: null, request: Object.assign({ actionId: "org.x.y", message: "Do it",
  iconName: "", prompt: "Password: ", echo: false, responseRequired: true, info: "", infoIsError: false,
  failures: 0, checking: false, startedAt: 1, timeoutMs: 120000 }, o) });

test("polkit: off, loading, error is loud, idle", () => {
  assert.equal(polkit.derive(null).state, "loading");
  assert.equal(polkit.derive({ status: "off" }).state, "off");
  const e = polkit.derive({ status: "error", error: "polkit agent did not register within 8000 ms" });
  assert.equal(e.state, "error");
  assert.equal(e.level, "warning");
  const i = polkit.derive({ status: "ready", request: null, last: { actionId: "a", outcome: "timeout", at: 5 } });
  assert.equal(i.state, "idle");
  assert.equal(i.label, "ok");
  assert.equal(i.detail.last, "timeout");
  assert.equal(i.detail.dropped, 0);
  assert.equal(polkit.derive({ status: "ready", request: null, dropped: 2 }).detail.dropped, 2);
  assert.deepEqual(i.actions, []);
});

test("polkit: request states, retry after a wrong password", () => {
  assert.equal(polkit.derive(req({ responseRequired: false })).state, "waiting");
  const p = polkit.derive(req());
  assert.equal(p.state, "prompt");
  assert.equal(p.level, "notice");
  assert.equal(p.detail.actionId, "org.x.y");
  assert.equal(p.detail.message, "Do it");
  const r = polkit.derive(req({ failures: 2 }));
  assert.equal(r.state, "retry");
  assert.equal(r.level, "warning");
  assert.equal(r.detail.failures, 2);
  assert.equal(polkit.derive(req({ checking: true, responseRequired: false })).state, "checking");
  assert.equal(polkit.derive(req({ prompt: "" })).detail.prompt, "Password:");
});

test("polkit: cancel first and always enabled; submit only at a prompt; reasons never echo the response", () => {
  const p = polkit.derive(req());
  assert.deepEqual(p.actions.map((a) => a.id), ["cancel", "submit"]);
  assert.equal(p.actions[0].role, "dismiss");
  assert.equal(polkit.validate(p, "submit", { response: "hunter2" }), "");
  assert.equal(polkit.validate(p, "cancel", {}), "");
  const checking = polkit.derive(req({ checking: true, responseRequired: false }));
  const why = polkit.validate(checking, "submit", { response: "hunter2" });
  assert.match(why, /disabled: checking/);
  assert.ok(!why.includes("hunter2"));
  assert.match(polkit.validate(p, "submit", { response: 42 }), /needs a response string/);
  assert.match(polkit.validate(polkit.derive({ status: "ready", request: null }), "cancel", {}), /no action/);
});

// ---- config
test("Stage 5 keys: notifications and polkit", () => {
  const d = parseConfig("{}");
  assert.deepEqual(d.config.notifications, { enabled: true, external: "none", dnd: false, timeoutMs: 5000, historyMax: 50, popupsMax: 4, savedMax: 50, savedDays: 7 });
  assert.deepEqual(d.config.polkit, { enabled: false, timeoutMs: 120000 });   // external agent by default
  assert.equal(parseConfig(JSON.stringify({ polkit: { enabled: true } })).config.polkit.enabled, true);
  const r = parseConfig(JSON.stringify({ notifications: { dnd: true, popupsMax: 0 }, polkit: { timeoutMs: 5 } }));
  assert.equal(r.config.notifications.dnd, true);
  assert.equal(r.config.notifications.popupsMax, 4);
  assert.equal(r.config.polkit.timeoutMs, 120000);
  assert.deepEqual(r.errors.map((e) => e.key).sort(), ["notifications.popupsMax", "polkit.timeoutMs"]);
});

test("body markup: self-closing kept tags are ignored, tags stop after MAX_TEXT/MAX_TAGS, and unsafe entities stay literal", () => {
  assert.deepEqual(sanitize("hi <b/>there"), { rich: "hi there", text: "hi there" });
  const huge = "a".repeat(2000) + "<b>".repeat(500);
  const out = sanitize(huge);
  assert.equal(out.text.length, 2000);
  assert.equal(out.rich, "a".repeat(2000));

  const tagBomb = sanitize("<b>".repeat(10000) + "ok");
  assert.ok(tagBomb.text.length <= 2000 && tagBomb.rich.length < 10000, `unexpected rich length: ${tagBomb.rich.length}`);

  assert.deepEqual(sanitize("&#xD800;&#1;&#7;safe"), {
    rich: "&amp;#xD800;&amp;#1;&amp;#7;safe",
    text: "&#xD800;&#1;&#7;safe",
  });
});
