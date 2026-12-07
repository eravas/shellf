import { test } from "node:test";
import assert from "node:assert/strict";
import { sectionsFor, parseHyprland, parseMango } from "../../presentation/keybinds.mjs";

const SAMPLE_HYPR = `
local mod = "SUPER"
local fileManager = "pcmanfm-qt"
hl.bind({ mod }, "slash", "exec", "shellf ipc call shellf cheatsheet")
hl.bind({ mod }, "space", "exec", "rofi -show combi")
hl.bind({ mod }, "R", "exec", "rofi -show drun")
hl.bind({ mod, "SHIFT" }, "V", "exec", "cliphist list | rofi -dmenu | cliphist decode | wl-copy")
hl.bind({ mod }, "N", "exec", "shellf ipc call shellf popover notifications")
hl.bind({ mod }, "E", "exec", fileManager)
hl.bind({ mod, "SHIFT" }, "R", "exec", "flameshot gui")
for i = 1, 10 do
  hl.bind({ mod }, tostring(i % 10), "workspace", tostring(i))
end
hl.bind({ mod }, "Q", "killactive", "")
`;

const SAMPLE_MANGO = `
bind=SUPER,slash,spawn,shellf ipc call shellf cheatsheet
bind=SUPER,space,spawn,rofi -show combi
bind=SUPER,r,spawn,rofi -show drun
bind=SUPER+SHIFT,v,spawn,sh -c 'cliphist list | rofi -dmenu | cliphist decode | wl-copy'
bind=SUPER,n,spawn,shellf ipc call shellf popover notifications
bind=SUPER,e,spawn,pcmanfm-qt
bind=SUPER+SHIFT,r,spawn,flameshot gui
bind=SUPER+SHIFT,q,spawn,shellf ipc call shellf powerMenu
bind=SUPER,1,view,1,0
bind=SUPER,9,view,9,0
bind=SUPER+SHIFT,s,toggle_scratchpad
bind=SUPER,q,killclient
`;

test("keybinds fallback lists sections for both Hyprland and MangoWC", () => {
  const hypr = sectionsFor("hyprland");
  const mango = sectionsFor("ext-workspace");
  assert.equal(hypr.length, 4);
  assert.equal(mango.length, 4);
  const flat = (s) => s.flatMap((g) => g.items.map(([k, v]) => `${k}:${v}`)).join("\n");
  assert.match(flat(hypr), /SUPER \+ \/:Keybind cheat sheet/);
  assert.match(flat(mango), /SUPER \+ \/:Keybind cheat sheet/);
});

test("parseHyprland and parseMango parse compositor configs dynamically", () => {
  const h = parseHyprland(SAMPLE_HYPR);
  const m = parseMango(SAMPLE_MANGO);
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
