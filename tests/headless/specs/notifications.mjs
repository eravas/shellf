// The notification server: what clients see on the bus, popups, history, and who owns the name.
import { mkdirSync, writeFileSync, readFileSync, readdirSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { REPO, OUT, ok, same, sh, sleep, eventually, jsonLines, readJson, key, child, pointer } from "../lib/spec.mjs";
import { bar, panel } from "../lib/shell.mjs";

const NAME = "org.freedesktop.Notifications";
const EXPIRED = 1, DISMISSED = 2, CLOSED = 3;   // NotificationClosed reasons
const items = (d) => d.notifications.detail.items;
const item = (d, id) => items(d).find((x) => x.id === id);
const owner = () => { try { return Number(/^PID=(\d+)/m.exec(sh("busctl", ["--user", "status", NAME]))?.[1] ?? 0); } catch { return 0; } };

// A client with its own connection, which logs the signals it gets back.
function client() {
  const file = join(OUT, "notify-client.log");
  writeFileSync(file, "");
  const p = child("python3", [join(REPO, "tests/headless/fakes/notify-client.py"), file]);
  const events = () => jsonLines(file);
  let n = 0;
  return {
    events, tell: p.tell,
    async notify(o) {
      const tag = `n${++n}`;
      p.tell(`notify ${JSON.stringify(Object.assign({ tag }, o))}`);
      return (await eventually(`"${o.summary}" gets an id`, () => events().find((e) => e.ev === "id" && e.tag === tag))).id;
    },
    closed: (id, reason) => eventually(`notification ${id} is closed (reason ${reason})`, () => events().some((e) => e.ev === "closed" && e.id === id && e.reason === reason)),
    wasClosed: (id) => events().some((e) => e.ev === "closed" && e.id === id),
    actions: (id) => events().filter((e) => e.ev === "action" && e.id === id).map((e) => e.action),
  };
}

export default async function (t) {
  const c = client();
  await eventually("the client is up", () => c.events().some((e) => e.ev === "started"));
  const tiles = ["clock", "decor", "notifications", "battery"];
  const cfg = { bar: { tiles }, notifications: { timeoutMs: 1500, historyMax: 6, popupsMax: 3 } };

  await t.shell("notifications", { config: cfg, notifications: true, expect: [/shellf: notifications invoke: /] }, async (s) => {
    const clear = async () => { s.act("notifications", "dnd", { on: false }); s.act("notifications", "clear"); await s.want("cleared", (d) => items(d).length === 0); };
    const here = (id) => s.want("it arrives", (d) => item(d, id));

    await t.test("owns the name and says what it supports", async () => {
      ok(owner() === s.proc.pid && s.dump().notifications.detail.owner === "shellf", "this shell is the server", owner());
      c.tell("caps");
      const { caps } = await eventually("capabilities", () => c.events().find((e) => e.ev === "caps"));
      ok(["body", "body-markup", "actions", "icon-static", "persistence"].every((x) => caps.includes(x)) && !caps.includes("body-hyperlinks") && !caps.includes("body-images"), "capabilities", caps);
    });
    await t.test("notify-send arrives as a popup, which ends while the history keeps it", async () => {
      sh("notify-send", ["-a", "tester", "Hello", "World"]);
      const d = await s.want("a popup", (x) => items(x)[0]?.popup && x.windows.notificationPopups.shown);
      const { id, app, summary, bodyText } = items(d)[0];
      same([app, summary, bodyText], ["tester", "Hello", "World"], "app, summary, body");
      await s.want("the popup ends", (x) => item(x, id) && !item(x, id).popup);
      ok(!c.wasClosed(id), "the client isn't told it was closed");
    });
    await t.test("markup is sanitized: scripts and unknown tags go, stray < is text, the summary is plain", async () => {
      const id = await c.notify({ summary: "Markup <b>not</b> here", body: '<b>bold</b> <i>it</i> <a href="https://x">link</a> <script>s()</script> a < b' });
      const n = item(await here(id), id);
      same([n.bodyRich, n.summary], ["<b>bold</b> <i>it</i> link s() a &lt; b", "Markup <b>not</b> here"], "body and summary");
    });
    await t.test("how long a popup stays: the sender's time; 0 and critical stay", async () => {
      await clear();
      const brief = await c.notify({ summary: "brief", timeout: 400 }), sticky = await c.notify({ summary: "sticky", timeout: 0 }), crit = await c.notify({ summary: "critical", hints: { urgency: 2 } });
      await s.want("the brief one ends", (d) => item(d, brief) && !item(d, brief).popup, 1400);
      await sleep(1800);
      const d = s.dump();
      ok(item(d, sticky).popup && item(d, crit).popup && d.notifications.level === "critical", "the others are up, level critical", d.notifications.level);
      s.act("notifications", "dismiss", { id: crit });
      await c.closed(crit, DISMISSED);
      c.tell(`close ${sticky}`);
      await c.closed(sticky, CLOSED);
      await s.want("both gone", (x) => !item(x, sticky) && !item(x, crit));
    });
    await t.test("a replacement keeps the id and pops up again", async () => {
      const id = await c.notify({ summary: "v1", timeout: 300 });
      await s.want("v1 ended", (d) => item(d, id) && !item(d, id).popup);
      ok(await c.notify({ replaces: id, summary: "v2" }) === id, "same id");
      const d = await s.want("v2", (x) => item(x, id)?.summary === "v2");
      ok(item(d, id).popup, "shown again");
    });
    await t.test("actions: listed in order, sent to the app; unlisted ones refused; resident ones stay", async () => {
      const id = await c.notify({ summary: "act", actions: ["default", "Open", "yes", "Yes"] });
      same(item(await here(id), id).actions, [{ id: "default", label: "Open" }, { id: "yes", label: "Yes" }], "actions");
      ok(s.act("notifications", "invoke", { id, action: "nope" }) === "refused", "unlisted");
      ok(s.act("notifications", "invoke", { id, action: "yes" }) === "ok", "listed");
      await c.closed(id, DISMISSED);
      same(c.actions(id), ["yes"], "what the app got");
      const stay = await c.notify({ summary: "resident", actions: ["go", "Go"], hints: { resident: true } });
      await here(stay);
      s.act("notifications", "invoke", { id: stay, action: "go" });
      await s.want("kept, its popup gone", (d) => c.actions(stay).length === 1 && item(d, stay) && !item(d, stay).popup);
    });
    await t.test("a transient one leaves with its popup", async () => {
      const id = await c.notify({ summary: "transient", hints: { transient: true } });
      await c.closed(id, EXPIRED);
      ok(!item(s.dump(), id), "not in the history");
    });
    await t.test("do not disturb: only critical ones pop up; from the bar or the config", async () => {
      ok(s.act("notifications", "dnd", { on: true }) === "ok", "on");
      await s.want("dnd", (d) => d.notifications.state === "dnd");
      const quiet = await c.notify({ summary: "quiet" }), loud = await c.notify({ summary: "loud", hints: { urgency: 2 } });
      await here(quiet);
      const d = await here(loud);
      same([item(d, quiet).popup, item(d, loud).popup], [false, true], "popups");
      s.act("notifications", "dnd", { on: false });
      s.writeConfig(Object.assign({}, cfg, { notifications: Object.assign({ dnd: true }, cfg.notifications) }));
      await s.want("dnd from the config", (x) => x.notifications.state === "dnd");
      s.writeConfig(cfg);
      await s.want("off again", (x) => x.notifications.state === "ok");
    });
    await t.test("history and popups are capped; the oldest expire", async () => {
      await clear();
      const ids = [];
      for (let i = 0; i < 8; i++) ids.push(await c.notify({ summary: `fill ${i}`, timeout: 0 }));
      const d = await s.want("six kept", (x) => items(x).length === 6 && item(x, ids[7]));
      ok(d.notifications.detail.popups.length <= 3, "at most three popups", d.notifications.detail.popups.length);
      await c.closed(ids[0], EXPIRED);
      await clear();
    });
    await t.test("on the popup: left click is the default action, a button its own; however it goes, the history keeps it", async () => {
      const actions = ["default", "Open", "other", "Other"];
      const press = async (id, role, button) => pointer.click(await s.findOnPopup(id, role), button);
      for (const [role, button, sent] of [["card", "left", ["default"]], ["action:other", "left", ["other"]]]) {
        const id = await c.notify({ summary: `click ${role}`, actions, timeout: 0 });
        await press(id, role, button);
        await c.closed(id, DISMISSED);
        same(c.actions(id), sent, `${role}: actions sent`);
        const d = await s.want("still in the history, without its actions", (x) => items(x).some((n) => n.summary === `click ${role}`));
        same(items(d).find((n) => n.summary === `click ${role}`).actions, [], "its app no longer listens");
      }
      for (const [role, button, acts] of [["hide", "left", actions], ["card", "right", actions], ["card", "left", []]]) {
        const id = await c.notify({ summary: `close by ${role} ${button}`, actions: acts, timeout: 0, hints: { urgency: 2 } });
        await press(id, role, button);
        const d = await s.want("its popup is gone, it is kept", (x) => item(x, id) && !item(x, id).popup);
        ok(!c.wasClosed(id) && c.actions(id).length === 0, "the app hears nothing");
        ok(d.notifications.level === "normal", "a critical one put away is no longer loud", d.notifications.level);
      }
      await clear();
    });
    await t.test("the tile is on the bar only while there is something to read, or its panel is open", async () => {
      const shown = (d) => bar(d).regions.some((r) => r.name === "notifications" && !r.hidden);
      await clear();
      await s.want("no tile", (d) => !shown(d));
      await c.notify({ summary: "something to read" });
      await s.want("a tile", shown);
      await s.open("notifications");
      s.act("notifications", "clear");
      await s.want("cleared, the tile stays under its panel", (d) => items(d).length === 0 && shown(d));
      await key("Escape");
      await s.closed();
      await s.want("no tile again", (d) => !shown(d));
      await s.open("notifications");
      await s.want("the panel opens without one too", (d) => panel(d).phase === "open" && shown(d));
      await key("Escape");
      await s.closed();
      await s.want("and it goes again", (d) => !shown(d));
    });
    await t.test("the history panel takes the popups' place; its first button is do not disturb", async () => {
      const id = await c.notify({ summary: "under the history", timeout: 0 });
      await s.findOnPopup(id, "card");
      await s.open("notifications");
      await s.want("popups are hidden", (d) => !d.windows.notificationPopups.shown);
      await s.toButton("dnd");
      await key("Return");
      await s.want("dnd", (d) => d.notifications.state === "dnd");
      await key("Escape");
      await s.closed();
      await clear();
    });

    await t.test("the history panel: by pointer, × deletes one for good and leaves the rest", async () => {
      const a = await c.notify({ summary: "stays", timeout: 0 }), b = await c.notify({ summary: "goes", timeout: 0 });
      await here(b);
      await s.open("notifications");
      await s.click(`delete:${b}`);
      await c.closed(b, DISMISSED);
      const d = await s.want("one left", (x) => items(x).length === 1);
      ok(item(d, a) && panel(d).phase === "open", "the other one, panel still open");
      await clear();
    });
    await t.test("the history panel: one whose action ran can be deleted too, and stays deleted", async () => {
      const id = await c.notify({ summary: "answered", actions: ["yes", "Yes"], timeout: 0 });
      await here(id);
      await s.open("notifications");
      await s.click(`noteaction:${id}:yes`);
      await c.closed(id, DISMISSED);
      same(c.actions(id), ["yes"], "what the app got");
      await s.closed();
      const kept = items(await s.want("kept", (d) => items(d).length === 1 && items(d)[0].summary === "answered"))[0];
      await s.open("notifications");
      await s.click(`delete:${kept.id}`);
      await s.want("deleted", (d) => items(d).length === 0);
      await s.never("it comes back", (d) => items(d).length > 0);
    });

    // A second server waits while the name is taken, and takes over when it is free.
    await t.shell("standby", { config: cfg, notifications: true, expect: [/Could not register notification server/, /Registration will be attempted again/] }, async (two) => {
      await t.test("a second server says who owns the name, and takes over once it is free", async () => {
        await two.want("names the owner", (d) => d.notifications.state === "unavailable" && d.notifications.detail.error.includes(`(pid ${s.proc.pid})`));
        s.ready = false;
        s.ipc("quit");
        await s.proc.gone;
        await two.want("it is the server now", (d) => d.notifications.state === "ok" && owner() === two.proc.pid, 8000);
      });
    });
  });

  await t.shell("long-history", { config: { bar: { tiles }, notifications: { historyMax: 40 } }, notifications: true }, async (s) => {
    await t.test("a long history scrolls inside its panel; the buttons stay in view", async () => {
      for (let i = 0; i < 40; i++) c.tell(`notify ${JSON.stringify({ tag: `long${i}`, summary: `long ${i}`, body: "some words ".repeat(20) })}`);
      await s.want("forty kept", (d) => items(d).length === 40);
      const d = await s.open("notifications"), p = panel(d);
      ok(p.bodyScroll.contentHeight > p.bodyScroll.viewHeight && p.contentHeight <= p.viewHeight + 1, "only the list scrolls", [p.bodyScroll, p.contentHeight, p.viewHeight]);
      ok(p.panel.y >= 0 && p.panel.x >= 0, "on the screen", p.panel);
      await pointer.wheel(await s.find(`delete:${items(d)[0].id}`), -5);
      await s.want("the wheel scrolls it", (x) => panel(x).bodyScroll.scrollY > 0);
    });
    await t.test("by keyboard: End and Up walk the list and scroll to it, Delete deletes and goes on, Tab leaves for the buttons", async () => {
      const ids = items(await s.open("notifications")).map((n) => String(n.id));
      const on = (id) => s.want(`on ${id}`, (d) => panel(d).bodySelected === id);
      await key("Down");
      await on(ids[0]);
      await key("End");
      await on(ids[39]);
      await s.want("scrolled to the end", (d) => { const b = panel(d).bodyScroll; return Math.abs(b.scrollY + b.viewHeight - b.contentHeight) < 2; });
      await key("Up");
      await on(ids[38]);
      const at = panel(await s.settled()).bodyScroll.scrollY;
      await key("Delete");
      await on(ids[39]);
      const d = await s.want("one fewer", (x) => items(x).length === 39 && !items(x).some((n) => String(n.id) === ids[38]));
      ok(at > 0 && panel(d).bodyScroll.scrollY > 0, "the list didn't jump back to the top", panel(d).bodyScroll);
      await s.toButton("clear");
      await key("Return");
      await s.want("cleared", (x) => items(x).length === 0);
      await key("Escape");
      await s.closed();
    });
  });

  // History across restarts.
  const state = join(OUT, "saved"), file = join(state, "notifications.json");
  mkdirSync(state, { recursive: true });
  const kept = { config: { bar: { tiles }, notifications: { timeoutMs: 60000, savedMax: 10, savedDays: 7 } }, env: { SHELLF_STATE_DIR: state }, notifications: true };
  const saved = () => (readJson(file)?.items ?? []).map((x) => x.summary).sort().join();
  await t.shell("saved-1", kept, async (s) => {
    await t.test("the history is saved as it changes, sanitized, without transient ones", async () => {
      sh("notify-send", ["-a", "keeper", "one", "<b>bold</b> &amp; plain"]);
      sh("notify-send", ["-a", "keeper", "two", "second"]);
      sh("notify-send", ["-e", "-a", "keeper", "transient", "not kept"]);
      await s.want("all three arrived", (d) => items(d).length === 3);
      await eventually("two are saved", () => saved() === "one,two");
      ok(readJson(file).items.find((x) => x.summary === "one").bodyRich === "<b>bold</b> &amp; plain", "sanitized body");
      same(readdirSync(state), ["notifications.json"], "files left");
    });
  });
  await t.shell("saved-2", kept, async (s) => {
    await t.test("after a restart it is back, without popups, and can be dismissed for good", async () => {
      const d = await s.want("both are back", (x) => items(x).length === 2);
      ok(d.notifications.detail.popups.length === 0 && d.notifications.detail.storeError === "", "no popups, no error");
      ok(d.notifications.actions.filter((x) => x.arg?.id < 0).every((x) => x.id === "dismiss"), "their apps are gone: only dismiss is offered");
      s.act("notifications", "dismiss", { id: items(d).find((x) => x.summary === "two").id });
      await eventually("saved too", () => saved() === "one");
    });
  });
  writeFileSync(file, '{"version": 1, "items": [ {"summary": "trunc');
  await t.shell("saved-corrupt", Object.assign({ expect: [/shellf notifications: .*unreadable/] }, kept), async (s) => {
    await t.test("a corrupt file is set aside untouched and reported; saving goes on", async () => {
      const d = await s.want("reported", (x) => /moved to/.test(x.notifications.detail.storeError));
      const aside = readdirSync(state).filter((x) => x.startsWith("notifications.json.corrupt-"));
      ok(aside.length === 1 && readFileSync(join(state, aside[0]), "utf8").includes('"trunc') && items(d).length === 0 && d.notifications.level === "notice", "set aside", aside);
      sh("notify-send", ["-a", "keeper", "after", "x"]);
      await eventually("saved again", () => saved() === "after");
    });
  });

  await t.shell("switched-off", { config: { notifications: { enabled: false } }, notifications: true }, async (s) => {
    await t.test("switched off in the config, it never takes the name, not even at startup", () => {
      ok(s.dump().notifications.state === "off" && owner() === 0 && !/egister(ed)? notification server/.test(s.log), "nobody owns it", owner());
    });
  });
  for (const [tag, busctl, why] of [["no-busctl", null, /busctl: not installed/], ["slow-busctl", `#!/bin/sh\nexec /usr/bin/sleep 30\n`, /did not answer within 1500 ms/]]) {
    const dir = join(OUT, tag);
    mkdirSync(dir, { recursive: true });
    symlinkSync("/bin/sh", join(dir, "sh"));
    if (busctl) writeFileSync(join(dir, "busctl"), busctl, { mode: 0o755 });
    await t.shell(tag, { config: { deadlines: { serviceReadyMs: 1500, processMs: 1500 } }, notifications: true, path: dir }, async (s) => {
      await t.test(`${tag}: not knowing who owns the name is an error that says why, in bounded time`, async () => {
        const d = await s.want("error", (x) => x.notifications.state === "error" && why.test(x.notifications.detail.error));
        ok(d.notifications.detail.live === false, "and it isn't called live");
      });
    });
  }
}
