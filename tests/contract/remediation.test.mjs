import { test } from "node:test";
import assert from "node:assert/strict";
import { rank } from "../../contract/fuzzy.mjs";
import { parse as parseGVariant } from "../../model/gvariant.mjs";
import { parseHyprland, parseMango } from "../../presentation/keybinds.mjs";
import { derive as deriveWorkspace } from "../../contract/workspace.mjs";
import { derive as deriveNetwork } from "../../contract/network.mjs";
import { onTick } from "../../model/clocktick.mjs";
import { derive as deriveTray, validate as validateTray } from "../../contract/tray.mjs";
import { safeJson } from "../../contract/shape.mjs";
import { derive as derivePower } from "../../contract/power.mjs";
import { derive as deriveBattery } from "../../contract/battery.mjs";

test("fuzzy.rank groups actions under their app with O(n) lookup", () => {
  const apps = [
    { id: "firefox", name: "Firefox", genericName: "Web Browser", keywords: [], exec: "firefox", actions: [{ id: "private", name: "Private Window" }] },
    { id: "priv", name: "Private Notes", genericName: "", keywords: [], exec: "notes", actions: [] },
  ];
  const r = rank("firefox", apps, 50);
  assert.equal(r[0].kind, "app");
  assert.equal(r[0].id, "firefox");
  assert.equal(r[1].kind, "action");
  assert.equal(r[1].id, "firefox");
  assert.equal(r[1].action, "private");
});

test("gvariant validates unicode escapes in strings and parses complex nested dicts", () => {
  assert.equal(parseGVariant("'\\u0041'"), "A");
  assert.throws(() => parseGVariant("'\\uD800'"), /bad unicode/);
  assert.throws(() => parseGVariant("'\\U00110000'"), /bad unicode/);
  assert.deepEqual(parseGVariant("({'a': <uint64 42>, 'b': <b'/dev/sda1\\x00'>},)"), [{ a: 42, b: "/dev/sda1" }]);
});

test("keybinds parses Mango 3-finger swipe, overview under Windows, spawn_shell, and Hyprland comments/gestures", () => {
  const mango = [
    "gesturebind=none,left,3,viewnext_have_client",
    "bind=SUPER,Tab,toggleworkspaceoverview",
    "bind=SUPER,x,spawn_shell,mytool",
    "bind=SUPER,q,spawn,kitty",
    "bind=SUPER,c,killclient,",
    "bind=SUPER,1,view,1",
  ].join("\n");
  const pm = parseMango(mango);
  assert.ok(pm);
  const win = pm.find((s) => s.title === "Windows");
  const ws = pm.find((s) => s.title === "Tags & Mouse");
  assert.ok(win.items.some(([, d]) => d === "Workspace overview"));
  assert.ok(ws.items.some(([k]) => k === "3-Finger Swipe"));

  const hypr = [
    "hl.bind(\"SUPER + Q\", hl.dsp.exec_cmd(\"kitty\")) -- launch 'term'",
    "hl.gesture(3, \"horizontal\", \"workspace\")",
    "hl.bind(\"SUPER + C\", hl.dsp.window.close())",
    "hl.bind(\"SUPER + M\", hl.dsp.exec_cmd(\"hyprctl dispatch exit\"))",
    "hl.bind(\"SUPER + 1\", hl.dsp.focus({ workspace = 1 }))",
  ].join("\n");
  const ph = parseHyprland(hypr);
  assert.ok(ph);
  const hws = ph.find((s) => s.title === "Workspaces & Mouse");
  assert.ok(hws.items.some(([k]) => k === "3-Finger Swipe"));
});

test("workspace multi-tag view allows deactivating focused slot", () => {
  const input = {
    status: "ready", kind: "ext-workspace", canActivate: true, focusedOutput: null,
    workspaces: [
      { key: "w1", index: 1, name: "1", output: "eDP-1", active: true, focused: false, urgent: false },
      { key: "w3", index: 3, name: "3", output: "eDP-1", active: true, focused: true, urgent: false },
    ],
  };
  const c = deriveWorkspace(input, { count: 4, names: [] }, "eDP-1");
  const act3 = c.actions.find((a) => a.arg?.slot === 3);
  assert.equal(act3.enabled, true);
});

test("network reports offline for unplugged wired-only machine and caps networks to actions length", () => {
  const c = deriveNetwork({
    status: "ready", backend: "NetworkManager", wifiEnabled: false, connectivity: "None",
    devices: [{ kind: "wired", interface: "eth0", connected: false, hasLink: false, state: "Disconnected" }],
  });
  assert.equal(c.state, "offline");

  const many = Array.from({ length: 15 }, (_, i) => ({ name: `net${i}`, connected: false, signal: 80 - i, known: true, secure: true, state: "Disconnected" }));
  const cw = deriveNetwork({
    status: "ready", backend: "NetworkManager", wifiEnabled: true, connectivity: "None",
    devices: [{ kind: "wifi", interface: "wlan0", connected: false, hasLink: false, state: "Disconnected" }],
    networks: many,
  });
  assert.equal(cw.detail.networks.length, 10);
});

test("clocktick.onTick does not stall on large backward NTP clock jumps", () => {
  const r = onTick(1700000100000, 1700000000000, 50);
  assert.ok("show" in r);
});

test("tray actions are hidden from generic buttons and validate checks arg types", () => {
  const c = deriveTray({ status: "ready", items: [{ key: "a#1", id: "a", title: "A", status: "active", icon: "x", tooltip: "", hasMenu: true, onlyMenu: false }] });
  assert.ok(c.actions.every((a) => a.hidden === true));
  assert.match(validateTray(c, "menu", { key: "a#1", window: {}, x: NaN, y: 0 }), /menu needs/);
});

test("shape.safeJson redacts secrets and survives circular QML objects", () => {
  const cyc = { password: "secret", passphrase: "p2" };
  cyc.self = cyc;
  const s = safeJson(cyc);
  assert.ok(!s.includes("secret"));
  assert.ok(!s.includes("p2"));
  assert.ok(s.includes("[circular]"));
});

test("power adds dismiss action on error and battery guards null percent", () => {
  const p = derivePower({ pending: "", busy: "", dryRun: false, needsConfirm: ["reboot"], last: { action: "reboot", ok: false, error: "denied" } });
  assert.equal(p.state, "error");
  assert.ok(p.actions.some((a) => a.id === "clearError" && a.role === "dismiss"));
  const b = deriveBattery({ status: "ready", present: true, percent: null, upowerState: "Discharging", onAC: false }, { warnPercent: 20, criticalPercent: 10 }, { status: "absent" });
  assert.equal(b.level, "normal");
});
