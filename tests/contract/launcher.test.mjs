import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { score, match, rank, TIER } from "../../contract/fuzzy.mjs";
import * as launcher from "../../contract/launcher.mjs";
import { parseKeys, shown, apps, execName, commandFor } from "../../model/apps.mjs";

// A .desktop file → the shape model/apps.mjs produces (enough for ranking tests: the
// [Desktop Entry] group, Exec split on spaces with field codes dropped, as Quickshell does).
function entry(path, id) {
  const kv = {};
  let group = "";
  for (const line of readFileSync(new URL(path, import.meta.url), "utf8").split("\n")) {
    if (line.startsWith("[")) { group = line.trim(); continue; }
    const i = line.indexOf("=");
    if (group === "[Desktop Entry]" && i > 0 && !line.startsWith("#")) kv[line.slice(0, i)] = line.slice(i + 1);
  }
  const command = (kv.Exec ?? "").split(" ").filter((w) => w && !/^%[a-zA-Z]$/.test(w));
  return apps([{ id, name: kv.Name, genericName: kv.GenericName ?? "", comment: kv.Comment ?? "", icon: kv.Icon ?? "",
    keywords: (kv.Keywords ?? "").split(";").filter((k) => k), command, actions: [] }], {}, ["Hyprland"])[0];
}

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
  const f = [["Firefox", TIER.name], ["Web Browser", TIER.genericName]];
  assert.ok(match("fire web", f) > 0);
  assert.equal(match("fire mail", f), 0);
  assert.ok(match("web", f) < match("fire", f));      // generic name weighs less
  assert.ok(match("browser", [["kw", TIER.name], [["browser", "internet"], TIER.keywords]]) > 0);   // keyword lists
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

// ---- Stage 6x: field tiers, the Exec name, empty keywords
// The real entry, copied from /usr/share/applications on the dev machine.
const PAVU = "./fixtures/org.pulseaudio.pavucontrol.desktop";

test("pavu finds Volume Control (the real pavucontrol entry)", () => {
  const pavu = entry(PAVU, "org.pulseaudio.pavucontrol");
  assert.equal(pavu.name, "Volume Control");
  assert.equal(pavu.exec, "pavucontrol");
  const r = rank("pavu", APPS.concat([pavu]));
  assert.equal(r[0]?.id, "org.pulseaudio.pavucontrol");
  assert.equal(rank("volume", APPS.concat([pavu]))[0].id, "org.pulseaudio.pavucontrol");
});

test("pavu still finds it by the Exec name alone (the entry without its pavucontrol keyword)", () => {
  const pavu = entry(PAVU, "org.pulseaudio.pavucontrol");
  const noKw = Object.assign({}, pavu, { keywords: pavu.keywords.filter((k) => !/pavu/i.test(k)) });
  assert.equal(rank("pavu", APPS.concat([noKw]))[0]?.id, "org.pulseaudio.pavucontrol");
});

test("Name beats Keywords for the same query, even an exact keyword against a name substring", () => {
  const list = [
    { id: "kw", name: "Sound Settings", keywords: ["mixer"], exec: "snd", actions: [] },          // exact keyword
    { id: "nm", name: "Studio Mixer Board", keywords: [], exec: "smb", actions: [] },               // word in the name
    { id: "gn", name: "Levels", genericName: "Mixer", keywords: [], exec: "lv", actions: [] },      // exact generic name
  ];
  assert.deepEqual(rank("mixer", list).map((x) => x.id), ["nm", "gn", "kw"]);
});

test("an Exec name never outranks a Name prefix, even an exact Exec match", () => {
  const list = [
    { id: "exec-exact", name: "Visual Studio", keywords: [], exec: "code", actions: [] },
    { id: "name-prefix", name: "Codeblocks IDE", keywords: [], exec: "cb", actions: [] },
  ];
  assert.deepEqual(rank("code", list).map((x) => x.id), ["name-prefix", "exec-exact"]);
  // and one long name prefix against a short exact exec (score differences can't cross tiers)
  const long = [{ id: "e", name: "Zed", keywords: [], exec: "codex", actions: [] },
    { id: "n", name: "Codex Desktop Application With A Very Long Name", keywords: [], exec: "x", actions: [] }];
  assert.equal(rank("codex", long)[0].id, "n");
});

test("subsequence matches rank below every contiguous match, Name first among them", () => {
  const list = [
    { id: "sub-name", name: "Terminal Emulator Manager", keywords: [], exec: "tem", actions: [] },   // "tm" only as t…m
    { id: "kw", name: "Other", keywords: ["tm"], exec: "o", actions: [] },
  ];
  assert.deepEqual(rank("tm", list).map((x) => x.id), ["kw", "sub-name"]);
  assert.ok(score("ffx", "Firefox") < 500 && score("fire", "Firefox") >= 500);
});

test("empty or missing Keywords are handled", () => {
  for (const keywords of [[], [""], undefined, ""]) {
    const list = [{ id: "a", name: "Alpha", keywords, exec: "alpha", actions: [] }];
    assert.equal(rank("alp", list)[0].id, "a");
    assert.deepEqual(rank("zzz", list), []);
    assert.deepEqual(rank("", list).map((x) => x.id), ["a"]);
  }
  const k = entry(PAVU, "org.pulseaudio.pavucontrol");
  assert.ok(Array.isArray(k.keywords) && !k.keywords.includes(""));
});

test("desktop actions match by their own names", () => {
  const r = rank("private", APPS);
  assert.deepEqual([r[0].kind, r[0].id, r[0].action], ["action", "firefox", "new-private-window"]);
  assert.equal(r.length, 1);
});

test("execName: env assignments, paths, wrappers", () => {
  assert.equal(execName(["/usr/bin/kitty"]), "kitty");
  assert.equal(execName(["env", "GDK_BACKEND=x11", "FOO=1", "/opt/app/bin/foo", "--x"]), "foo");
  assert.equal(execName(["FOO=1", "bar"]), "bar");
  assert.equal(execName(["flatpak", "run", "--branch=stable", "--command=calc", "org.gnome.Calculator"]), "Calculator");
  assert.equal(execName(["sh", "-c", "FOO=1 exec /usr/bin/bar --x"]), "bar");
  assert.equal(execName(["prime-run", "steam", "steam://rungameid/1"]), "steam");
  assert.equal(execName(["uwsm", "app", "--", "firefox"]), "firefox");
  assert.equal(execName(["env", "-u", "X", "nice", "-n", "5", "blender"]), "blender");
  assert.equal(execName(["/home/u/Apps/Obsidian.AppImage"]), "Obsidian");
  assert.equal(execName([]), "");
  assert.equal(execName(undefined), "");
});

// Stage 10e: the command comes from the raw Exec (model/exec.mjs), not Quickshell's.
test("apps: the command is parsed from execString, with %c %k %i filled from the entry", () => {
  const keys = parseKeys("ed\tseen\t/usr/share/applications\ned\tfile\t/usr/share/applications/ed.desktop\ned\tend\t");
  assert.equal(keys.ed.file, "/usr/share/applications/ed.desktop");
  const [a] = apps([{ id: "ed", name: "Ed", icon: "ed-icon", execString: "ed --name %c %k %i %F", command: ["ed", "--name"],
    actions: [{ id: "new", name: "New", icon: "", execString: "ed --new %U", command: ["ed", "--new"] }] }], keys, []);
  assert.deepEqual(a.command, ["ed", "--name", "Ed", "/usr/share/applications/ed.desktop", "--icon", "ed-icon"]);
  assert.equal(a.execError, "");
  assert.deepEqual(a.actions[0].command, ["ed", "--new"]);
  assert.equal(a.exec, "ed");
});

test("apps: an Exec that doesn't parse falls back to Quickshell's command and says why; nothing at all → left out", () => {
  const r = commandFor('ed "unclosed', ["ed"], {});
  assert.deepEqual(r.command, ["ed"]);
  assert.match(r.execError, /unterminated quote/);
  assert.equal(apps([{ id: "x", name: "X", execString: "%z", command: [] }], { x: { onlyShowIn: [], notShowIn: [], tryExec: "", tryExecFound: true, file: "" } }, []).length, 0);
});
