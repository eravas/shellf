import { test } from "node:test";
import assert from "node:assert/strict";
import { sectionsFor } from "../../presentation/keybinds.mjs";

test("keybinds cheat sheet lists sections for both Hyprland and MangoWC, including cheat sheet bind", () => {
  const hypr = sectionsFor("hyprland");
  const mango = sectionsFor("ext-workspace");
  assert.equal(hypr.length, 4);
  assert.equal(mango.length, 4);
  const flat = (s) => s.flatMap((g) => g.items.map(([k, v]) => `${k}:${v}`)).join("\n");
  assert.match(flat(hypr), /SUPER \+ \/:This cheat sheet/);
  assert.match(flat(mango), /SUPER \+ \/:This cheat sheet/);
  assert.match(flat(hypr), /SUPER \+ 1\.\.0/);
  assert.match(flat(mango), /SUPER \+ 1\.\.9/);
  assert.match(flat(mango), /SUPER \+ SHIFT \+ S:Send to scratchpad/);
});
