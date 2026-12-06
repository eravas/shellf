import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { sectionsFor, parseHyprland, parseMango } from "../../presentation/keybinds.mjs";

test("keybinds fallback lists sections for both Hyprland and MangoWC", () => {
  const hypr = sectionsFor("hyprland");
  const mango = sectionsFor("ext-workspace");
  assert.equal(hypr.length, 4);
  assert.equal(mango.length, 4);
  const flat = (s) => s.flatMap((g) => g.items.map(([k, v]) => `${k}:${v}`)).join("\n");
  assert.match(flat(hypr), /SUPER \+ \/:Keybind cheat sheet/);
  assert.match(flat(mango), /SUPER \+ \/:Keybind cheat sheet/);
});

test("parseHyprland and parseMango parse the shipped session configs dynamically", () => {
  const hyprLua = readFileSync(new URL("../../session/config/hypr/.config/hypr/hyprland.lua", import.meta.url), "utf8");
  const mangoConf = readFileSync(new URL("../../session/config/mango/.config/mango/config.conf", import.meta.url), "utf8");
  const h = parseHyprland(hyprLua);
  const m = parseMango(mangoConf);
  assert.ok(h && h.length === 4);
  assert.ok(m && m.length === 4);
  const flat = (s) => s.flatMap((g) => g.items.map(([k, v]) => `${k}:${v}`)).join("\n");
  assert.match(flat(h), /SUPER \+ \/:Keybind cheat sheet/);
  assert.match(flat(h), /SUPER \+ SPACE:Unified launcher \(rofi\)/);
  assert.match(flat(h), /SUPER \+ R:App launcher \(rofi\)/);
  assert.match(flat(h), /SUPER \+ SHIFT \+ V:Clipboard history \(cliphist\)/);
  assert.match(flat(h), /SUPER \+ N:Notifications/);
  assert.match(flat(h), /SUPER \+ E:fileManager \(pcmanfm-qt\)/);
  assert.match(flat(h), /SUPER \+ SHIFT \+ R:Region screenshot \(flameshot\)/);
  assert.match(flat(h), /SUPER \+ 1\.\.0:Switch workspace/);
  assert.match(flat(m), /SUPER \+ \/:Keybind cheat sheet/);
  assert.match(flat(m), /SUPER \+ SPACE:Unified launcher \(rofi\)/);
  assert.match(flat(m), /SUPER \+ R:App launcher \(rofi\)/);
  assert.match(flat(m), /SUPER \+ SHIFT \+ V:Clipboard history \(cliphist\)/);
  assert.match(flat(m), /SUPER \+ N:Notifications/);
  assert.match(flat(m), /SUPER \+ E:pcmanfm-qt/);
  assert.match(flat(m), /SUPER \+ SHIFT \+ R:Region screenshot \(flameshot\)/);
  assert.match(flat(m), /SUPER \+ SHIFT \+ Q:Power menu/);
  assert.match(flat(m), /SUPER \+ 1\.\.9:Switch tag/);
  assert.match(flat(m), /SUPER \+ SHIFT \+ S:Move to scratchpad/);
});
