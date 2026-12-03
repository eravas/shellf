import { test } from "node:test";
import assert from "node:assert/strict";
import { score, match, rank } from "../../contract/fuzzy.mjs";
import * as launcher from "../../contract/launcher.mjs";
import { parseKeys, shown, apps } from "../../model/apps.mjs";

// ---- fuzzy
test("score: exact > prefix > word start > substring > subsequence > none", () => {
  const s = (q, t) => score(q, t);
  assert.ok(s("firefox", "Firefox") > s("fire", "Firefox"));
  assert.ok(s("fire", "Firefox") > s("fox", "Mozilla Fox Browser"));
  assert.ok(s("fox", "Mozilla Fox Browser") > s("fox", "Firefox"));
  assert.ok(s("fox", "Firefox") > s("ffx", "Firefox"));
  assert.ok(s("ffx", "Firefox") > 0);
  assert.equal(s("xyz", "Firefox"), 0);
  assert.equal(s("", "Firefox"), 0);
  assert.equal(s("FIRE", "firefox"), s("fire", "Firefox"));   // case-insensitive
});

test("subsequence prefers letters in a row and at word starts", () => {
  assert.ok(score("vsc", "Visual Studio Code") > score("vsc", "Advanced Visual Script"));
  assert.ok(score("term", "xterm") > score("trm", "xterm"));
});

test("match: every word must hit some field; best weighted field per word", () => {
  const f = [["Firefox", 1], ["Web Browser", 0.7]];
  assert.ok(match("fire web", f) > 0);
  assert.equal(match("fire mail", f), 0);
  assert.ok(match("web", f) < match("fire", f));      // generic name weighs less
  assert.ok(match("browser", [["kw", 1], [["browser", "internet"], 0.6]]) > 0);   // keyword lists
});

const APPS = [
  { id: "firefox", name: "Firefox", genericName: "Web Browser", comment: "Browse the Web", keywords: ["internet", "www"], exec: "firefox", icon: "firefox",
    actions: [{ id: "new-private-window", name: "New Private Window" }, { id: "new-window", name: "New Window" }] },
  { id: "kitty", name: "kitty", genericName: "Terminal emulator", comment: "", keywords: ["shell"], exec: "kitty", icon: "kitty", actions: [] },
  { id: "thunar", name: "Thunar File Manager", genericName: "File Manager", comment: "", keywords: [], exec: "thunar", icon: "", actions: [] },
  { id: "org.gnome.Calculator", name: "Calculator", genericName: "", comment: "Perform calculations", keywords: ["math"], exec: "gnome-calculator", icon: "", actions: [] },
];

test("rank: empty query lists every app alphabetically, no actions", () => {
  const r = rank("", APPS);
  assert.deepEqual(r.map((x) => x.id), ["org.gnome.Calculator", "firefox", "kitty", "thunar"]);
  assert.ok(r.every((x) => x.kind === "app"));
});

test("rank: name beats generic name and keywords; exec name counts", () => {
  assert.equal(rank("term", APPS)[0].id, "kitty");          // generic name "Terminal emulator"
  assert.equal(rank("math", APPS)[0].id, "org.gnome.Calculator");   // keyword
  assert.equal(rank("gnome-calc", APPS)[0].id, "org.gnome.Calculator");   // exec name
  assert.deepEqual(rank("zzz", APPS), []);
});

test("rank: desktop actions are secondary entries, below their app, naming it", () => {
  const r = rank("firefox private", APPS);
  assert.equal(r[0].kind, "action");                        // only the action has "private"
  assert.deepEqual([r[0].id, r[0].action, r[0].name, r[0].sub], ["firefox", "new-private-window", "New Private Window", "Firefox"]);
  const f = rank("firefox", APPS);
  assert.equal(f[0].kind, "app");                           // the app before its actions
  assert.ok(f.slice(1).every((x) => x.kind === "action" && x.sub === "Firefox"));
});

test("rank: an action goes right under its app even when another app scores between them", () => {
  const two = [
    { id: "alpha", name: "Alpha Editor", actions: [{ id: "new", name: "New Window" }] },
    { id: "nested", name: "Nested App", actions: [] },
  ];
  const r = rank("a", two);
  assert.deepEqual(r.map((x) => `${x.kind}:${x.id}`), ["app:alpha", "action:alpha", "app:nested"]);
});

test("rank: capped at max", () => {
  const many = Array.from({ length: 80 }, (_, i) => ({ id: `a${i}`, name: `App ${i}`, actions: [] }));
  assert.equal(rank("app", many, 50).length, 50);
});

// ---- the app list (model/apps.mjs)
const KEYS = [
  "xfce-settings\tseen\t/usr/share/applications", "xfce-settings\tOnlyShowIn\tXFCE;", "xfce-settings\tend\t",
  "gnome-only\tseen\t/usr/share/applications", "gnome-only\tNotShowIn\tHyprland;KDE;", "gnome-only\tend\t",
  "needs-tool\tseen\t/usr/share/applications", "needs-tool\tTryExec\tnope", "needs-tool\tTryExecFound\t0", "needs-tool\tend\t",
  // a user override (first directory) without the key masks the system file's OnlyShowIn
  "override\tseen\t/home/u/.local/share/applications", "override\tend\t",
  "override\tseen\t/usr/share/applications", "override\tOnlyShowIn\tXFCE;", "override\tend\t",
].join("\n");

test("parseKeys: keys per id, first directory wins", () => {
  const k = parseKeys(KEYS);
  assert.deepEqual(k["xfce-settings"].onlyShowIn, ["XFCE"]);
  assert.deepEqual(k["gnome-only"].notShowIn, ["Hyprland", "KDE"]);
  assert.equal(k["needs-tool"].tryExecFound, false);
  assert.deepEqual(k.override.onlyShowIn, []);
});

test("shown: OnlyShowIn, NotShowIn, TryExec against the current desktops", () => {
  const k = parseKeys(KEYS), d = ["Hyprland"];
  assert.equal(shown(k["xfce-settings"], d), false);
  assert.equal(shown(k["xfce-settings"], ["XFCE"]), true);
  assert.equal(shown(k["gnome-only"], d), false);
  assert.equal(shown(k["gnome-only"], ["sway"]), true);
  assert.equal(shown(k["needs-tool"], d), false);
  assert.equal(shown(k.override, d), true);
  assert.equal(shown(undefined, d), true);       // no file seen (yet): not filtered
});

test("apps: filtered, exec name added, entries without a command dropped", () => {
  const raw = [
    { id: "xfce-settings", name: "Settings", command: ["xfce4-settings-manager"], actions: [] },
    { id: "kitty", name: "kitty", command: ["/usr/bin/kitty"], actions: [{ id: "x", name: "", command: ["kitty"] }, { id: "n", name: "New", command: ["kitty", "-1"] }] },
    { id: "broken", name: "Broken", command: [], actions: [] },
  ];
  const a = apps(raw, parseKeys(KEYS), ["Hyprland"]);
  assert.deepEqual(a.map((x) => x.id), ["kitty"]);
  assert.equal(a[0].exec, "kitty");
  assert.deepEqual(a[0].actions.map((x) => x.id), ["n"]);
});

test("apps: while a key re-read is pending, ids the keys don't know are held back", () => {
  const raw = [{ id: "kitty", name: "kitty", command: ["kitty"] }, { id: "new-one", name: "New", command: ["new"] }];
  const k = parseKeys("kitty\tseen\t/usr/share/applications\nkitty\tend\t");
  assert.deepEqual(apps(raw, k, ["Hyprland"], true).map((x) => x.id), ["kitty"]);
  assert.deepEqual(apps(raw, k, ["Hyprland"], false).map((x) => x.id), ["kitty", "new-one"]);
});

// ---- contract
const input = (o = {}) => Object.assign({ status: "ready", apps: APPS, filterError: "", open: false, query: "", openedAt: 0,
  lastError: "", last: null, external: { status: "ok", name: "fuzzel" } }, o);

test("launcher: loading, closed (open is primary), open (the bar button closes, results ranked)", () => {
  assert.equal(launcher.derive(null).state, "loading");
  const c = launcher.derive(input());
  assert.equal(c.state, "closed");
  assert.deepEqual(c.actions.find((a) => a.role === "primary").id, "open");
  assert.deepEqual(c.detail.results, []);
  const o = launcher.derive(input({ open: true, query: "fire" }));
  assert.equal(o.state, "open");
  assert.equal(o.actions[0].id, "close");
  assert.equal(o.actions[0].role, "primary");   // the bar button toggles
  assert.equal(o.detail.results[0].id, "firefox");
  assert.equal(o.detail.count, 4);
});

test("launcher: launch is exact per app and per desktop action; query is free text when open", () => {
  const o = launcher.derive(input({ open: true }));
  assert.equal(launcher.validate(o, "launch", { id: "kitty" }), "");
  assert.equal(launcher.validate(o, "launch", { id: "firefox", action: "new-window" }), "");
  assert.match(launcher.validate(o, "launch", { id: "nope" }), /does not take/);
  assert.equal(launcher.validate(o, "query", { text: "fi" }), "");
  assert.match(launcher.validate(o, "query", { text: 5 }), /needs a text/);
  assert.match(launcher.validate(o, "query", { text: "x".repeat(201) }), /needs a text/);
  assert.match(launcher.validate(launcher.derive(input()), "query", { text: "fi" }), /closed/);
  assert.ok(o.actions.filter((a) => a.id === "launch").every((a) => a.hidden && a.closes));
});

test("launcher: errors raise the level; the external launcher is an action, disabled if missing", () => {
  assert.equal(launcher.derive(input({ lastError: "systemd-run: not installed" })).level, "notice");
  assert.equal(launcher.derive(input({ filterError: "desktop-keys.sh: exit 1" })).level, "notice");
  const ext = launcher.derive(input({ external: { status: "absent", name: "fuzzel" } })).actions.find((a) => a.id === "external");
  assert.equal(ext.enabled, false);
  assert.match(ext.reason, /fuzzel is not installed/);
});
