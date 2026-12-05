import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { matches, fill, present, lines, meter, checkTokens } from "../../presentation/plain/skin.mjs";

const ROOT = new URL("../../", import.meta.url).pathname;
const tokens = JSON.parse(readFileSync(join(ROOT, "skins/plain/tokens-dark.json"), "utf8"));
const icons = JSON.parse(readFileSync(join(ROOT, "skins/plain/icons.json"), "utf8"));
const c = (name, state, level, label, detail) => ({ name, state, level, label, detail: Object.assign({ error: "" }, detail) });

test("matches: state, level, detail comparisons", () => {
  const x = c("v", "ok", "normal", "47%", { percent: 47, kind: "wifi" });
  assert.equal(matches(undefined, x), true);
  assert.equal(matches({ state: ["ok", "muted"] }, x), true);
  assert.equal(matches({ state: "muted" }, x), false);
  assert.equal(matches({ detail: { percent: { lt: 50, gte: 40 } } }, x), true);
  assert.equal(matches({ detail: { percent: { gt: 50 } } }, x), false);
  assert.equal(matches({ detail: { kind: { eq: "wired" } } }, x), false);
  assert.equal(matches({ detail: { missing: { gt: 1 } } }, x), false); // non-numbers never compare
});

test("fill: fields and tens, clamped; unknown field → no icon", () => {
  assert.equal(fill("battery-level-{percent:10}-symbolic", { percent: 87 }), "battery-level-80-symbolic");
  assert.equal(fill("battery-level-{percent:10}-symbolic", { percent: 100 }), "battery-level-100-symbolic");
  assert.equal(fill("battery-level-{percent:10}-symbolic", { percent: 3 }), "battery-level-0-symbolic");
  assert.equal(fill("x-{percent:10}", { percent: null }), "");
  assert.equal(fill("plain-symbolic", {}), "plain-symbolic");
});

test("present: level color wins over the rule's tint; hide never in error", () => {
  const low = present(icons.battery, c("battery", "discharging", "critical", "8%", { percent: 8 }));
  assert.deepEqual([low.icon, low.color, low.text], ["battery-level-0-symbolic", "critical", "8%"]);
  const charging = present(icons.battery, c("battery", "charging", "normal", "55%", { percent: 55 }));
  assert.equal(charging.icon, "battery-level-50-charging-symbolic");
  assert.equal(present(icons.battery, c("battery", "absent", "normal", "—", {})).hidden, true);
  assert.equal(present(icons.battery, c("battery", "error", "notice", "err", {})).hidden, false);
  const muted = present(icons.volume, c("volume", "muted", "normal", "47%", { percent: 47 }));
  assert.deepEqual([muted.icon, muted.color], ["audio-volume-muted-symbolic", "dim"]);
  assert.equal(present(icons.volume, c("volume", "ok", "normal", "80%", { percent: 80 })).icon, "audio-volume-high-symbolic");
  assert.equal(present(icons.volume, c("volume", "ok", "normal", "130%", { percent: 130 })).icon, "audio-volume-overamplified-symbolic");
});

test("present: network by kind, state and signal", () => {
  const n = (state, level, detail) => present(icons.network, c("network", state, level, "x", detail)).icon;
  assert.equal(n("online", "normal", { kind: "wifi", signal: 80 }), "network-wireless-signal-excellent-symbolic");
  assert.equal(n("online", "normal", { kind: "wifi", signal: 30 }), "network-wireless-signal-ok-symbolic");
  assert.equal(n("online", "normal", { kind: "wired", signal: null }), "network-wired-symbolic");
  assert.equal(n("limited", "warning", { kind: "wired" }), "network-wired-no-route-symbolic");
  assert.equal(n("portal", "warning", { kind: "wifi", signal: 60 }), "network-wireless-no-route-symbolic");
  assert.equal(n("radioOff", "notice", { kind: "none" }), "network-wireless-disabled-symbolic");
  assert.equal(n("unavailable", "notice", {}), "network-error-symbolic");
  // Time stays text; clock shows its date under it.
  const clock = present(icons.clock, c("clock", "ok", "normal", "07:39", { dateText: "Thu 3 Dec" }));
  assert.deepEqual([clock.icon, clock.text, clock.style, clock.sub], ["", "07:39", "time", "Thu 3 Dec"]);
});

test("lines and meter: only named, non-empty fields", () => {
  const b = c("battery", "discharging", "normal", "50%", { percent: 50, timeText: "2h 05m left", profile: "balanced", chargeLimit: null, profileError: "" });
  assert.deepEqual(lines(icons.battery, b), [{ title: "Estimate", value: "2h 05m left" }, { title: "Power profile", value: "balanced" }]);
  assert.equal(meter(icons.battery, b), 50);
  assert.equal(meter(icons.network, c("network", "online", "normal", "x", { signal: 50 })), null);
  assert.equal(meter(icons.volume, c("volume", "ok", "normal", "130%", { percent: 130 })), 100);
});

test("shipped dark tokens are complete; a gap is reported", () => {
  assert.deepEqual(checkTokens(tokens), []);
  const broken = JSON.parse(JSON.stringify(tokens));
  delete broken.colors.fg;
  broken.colors.bar = "dark";
  assert.deepEqual(checkTokens(broken).sort(), ["color dark isn't #rrggbb", "colors.fg missing"].sort());
  for (const [k, v] of Object.entries(icons)) if (!k.startsWith("_")) for (const r of v.rules ?? []) if (r.tint) assert.ok(r.tint in tokens.colors, `${k}: tint ${r.tint}`);
});

test("every bar component has skin rules", () => {
  for (const n of ["clock", "launcher", "workspace", "layout", "volume", "microphone", "brightness", "battery", "network",
    "bluetooth", "storage", "power", "tray", "config", "wallpaper"]) assert.ok(icons[n] && icons[n].rules, n);
});

// Every icon name the rules can produce, checked against the installed Adwaita (where it is
// installed: the cloud runner may not have it, and a missing icon falls back to the label).
const ADW = "/usr/share/icons/Adwaita";
test("every icon the skin can ask for exists in Adwaita", { skip: !existsSync(ADW) && "Adwaita not installed" }, () => {
  const have = new Set();
  const walk = (d) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else have.add(f.replace(/\.(svg|png)$/, "")); } };
  walk(ADW);
  const names = new Set();
  // For each rule, contracts that reach it (its state, its eq values, every percent/signal),
  // named by present(): rule order is respected, so an earlier rule can cover an edge case.
  for (const [k, v] of Object.entries(icons)) {
    if (k.startsWith("_")) continue;
    for (const r of v.rules ?? []) {
      const st = r.when?.state;
      const eqs = Object.fromEntries(Object.entries(r.when?.detail ?? {}).filter(([, t]) => "eq" in t).map(([f, t]) => [f, t.eq]));
      for (let p = 0; p <= 130; p += 1) {
        const name = present(v, c(k, Array.isArray(st) ? st[0] : st ?? "ok", "normal", "x", Object.assign({ percent: p, signal: p }, eqs))).icon;
        if (name) names.add(name);
      }
    }
  }
  const missing = [...names].filter((n) => !have.has(n));
  assert.deepEqual(missing, []);
});
