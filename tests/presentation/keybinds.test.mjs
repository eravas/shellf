import { test } from "node:test";
import assert from "node:assert/strict";
import { sectionsFor, parseHyprland, parseMango } from "../../presentation/keybinds.mjs";

// The format tools/build_keybinds.py (dotfiles) writes to keybinds.lua.
const SAMPLE_HYPR = `
-- AUTO-GENERATED from keybinds.toml
return function(hl)
  hl.bind("SUPER + SLASH", hl.dsp.exec_cmd("timeout 1 shellf ipc call shellf cheatsheet"))
  hl.bind("SUPER + COMMA", hl.dsp.exec_cmd("timeout 1 shellf ipc call shellf codex ''"))
  hl.bind("SUPER + SPACE", hl.dsp.exec_cmd("rofi -show combi"))
  hl.bind("SUPER + R", hl.dsp.exec_cmd("rofi -show drun"))
  hl.bind("SUPER + SHIFT + V", hl.dsp.exec_cmd("cliphist list | rofi -dmenu -p 'clip' | cliphist decode | wl-copy"))
  hl.bind("SUPER + N", hl.dsp.exec_cmd("timeout 1 shellf ipc call shellf popover notifications ''"))
  hl.bind("SUPER + E", hl.dsp.exec_cmd("pcmanfm-qt"))
  hl.bind("SUPER + SHIFT + R", hl.dsp.exec_cmd("flameshot gui"))
  hl.bind("SUPER + SHIFT + F", hl.dsp.exec_cmd([[mkdir -p "$HOME/Pictures" && grim "$HOME/Pictures/x.png"]]))
  hl.bind("SUPER + C", hl.dsp.window.close())
  hl.bind("SUPER + 1", hl.dsp.focus({ workspace = 1 }))
  hl.bind("SUPER + SHIFT + 1", hl.dsp.window.move({ workspace = 1 }))
end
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
bind=SUPER,s,toggle_scratchpad
bind=SUPER+SHIFT,s,minimized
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
  assert.match(flat(h), /SUPER \+ E:pcmanfm-qt/);
  assert.match(flat(h), /SUPER \+ ,:Codex/);
  assert.match(flat(h), /SUPER \+ SHIFT \+ F:Full screenshot/);
  assert.match(flat(h), /SUPER \+ C:Close window/);
  assert.match(flat(h), /SUPER \+ 1\.\.0:Switch workspace/);
  assert.match(flat(h), /SUPER \+ SHIFT \+ 1\.\.0:Move window to workspace/);
  assert.match(flat(h), /SUPER \+ SHIFT \+ R:Region screenshot \(flameshot\)/);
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
