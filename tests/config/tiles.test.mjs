import { test } from "node:test";
import assert from "node:assert/strict";
import { parseConfig } from "../../config/parse.mjs";
import {
  DEFAULT_TILES, SYSTEM_ITEMS, TILE_TYPES, canonicalType, validateTiles, normalizeTiles,
} from "../../config/tiles.mjs";

test("canonicalType resolves all tile types and aliases cleanly", () => {
  for (const t of TILE_TYPES) assert.equal(canonicalType(t), t);
  assert.equal(canonicalType("buffer"), "decor");
  assert.equal(canonicalType("workspace"), "workspaces");
  assert.equal(canonicalType("taskbar"), "windows");
  assert.equal(canonicalType("nope"), "");
});

test("validateTiles accepts strings, aliases, duplicates, and valid object overrides", () => {
  assert.equal(validateTiles(DEFAULT_TILES), null);
  assert.equal(validateTiles([]), null);
  assert.equal(validateTiles([
    "clock",
    { type: "clock", fill: "accent", pattern: "dots", patternColor: "#112233" },
    { type: "buffer", text: "BRT/CRG-02", pattern: "plusCorners", weight: 2, minLength: 40 },
    { type: "system", items: ["battery", "volume"], fill: "well" },
    { type: "workspaces", pattern: { kind: "stripes" } },
    "power",
    "theme",
  ]), null);
});

test("validateTiles rejects bad types, unknown keys, and mismatched options with index", () => {
  assert.match(validateTiles("clock"), /list/);
  assert.match(validateTiles(["clock", "badtile"]), /bar\.tiles\[1\].*badtile/);
  assert.match(validateTiles([{ type: "clock", nope: 1 }]), /bar\.tiles\[0\]\.nope/);
  assert.match(validateTiles([{ type: "clock", text: "x" }]), /bar\.tiles\[0\]\.text.*only valid on decor/);
  assert.match(validateTiles([{ type: "clock", weight: 2 }]), /bar\.tiles\[0\]\.weight.*only valid on decor/);
  assert.match(validateTiles([{ type: "clock", minLength: 10 }]), /bar\.tiles\[0\]\.minLength.*only valid on decor/);
  assert.match(validateTiles([{ type: "decor", weight: 0 }]), /bar\.tiles\[0\]\.weight.*positive/);
  assert.match(validateTiles([{ type: "decor", minLength: -1 }]), /bar\.tiles\[0\]\.minLength/);
  assert.match(validateTiles([{ type: "clock", items: ["volume"] }]), /bar\.tiles\[0\]\.items.*only valid on battery, audio/);
  assert.match(validateTiles([{ type: "system", items: [] }]), /bar\.tiles\[0\]\.items.*non-empty/);
  assert.match(validateTiles([{ type: "system", items: ["battery", "clock"] }]), /bar\.tiles\[0\]\.items\[1\]/);
  assert.match(validateTiles([{ type: "clock", fill: "" }]), /bar\.tiles\[0\]\.fill/);
});

test("normalizeTiles expands aliases, system items, decor props, and unique ids", () => {
  const norm = normalizeTiles([
    "clock",
    { type: "buffer", text: "BRT", weight: 2.5, minLength: 30, pattern: "plusCorners" },
    { type: "system", items: ["volume", "battery"] },
    "volume",
    "clock",
  ]);
  assert.equal(norm.length, 5);
  assert.deepEqual(norm.map((t) => [t.id, t.type, t.contract]), [
    ["t0", "clock", "clock"],
    ["t1", "decor", ""],
    ["t2", "system", ""],
    ["t3", "volume", "volume"],
    ["t4", "clock", "clock"],
  ]);
  assert.equal(norm[1].decor, true);
  assert.equal(norm[1].text, "BRT");
  assert.equal(norm[1].weight, 2.5);
  assert.equal(norm[1].minLength, 30);
  assert.deepEqual(norm[2].items, ["volume", "battery"]);
  assert.deepEqual(norm[3].items, ["volume"]);
  // The groups and what they hold; `system` alone is the collapsible tile with a contract of its own.
  const g = Object.fromEntries(normalizeTiles(["battery", "audio", "display", "network", "system"]).map((t) => [t.type, t]));
  assert.deepEqual(g.audio.items, ["volume", "microphone"]);
  assert.deepEqual(g.display.items, ["brightness"]);
  assert.deepEqual(g.network.items, ["network", "bluetooth"]);
  assert.deepEqual([g.battery.items, g.battery.contract], [["battery"], "battery"]);
  assert.deepEqual([g.system.items, g.system.contract], [["cpu", "memory", "disk", "battery", "theme", "power"], "system"]);
  assert.equal(norm[2].contract, "");
});

test("parseConfig validates bar.tiles and falls back per-key on error", () => {
  const ok = parseConfig(JSON.stringify({
    bar: { tiles: ["clock", { type: "decor", text: "BRT" }, "power"] },
  }));
  assert.equal(ok.ok, true);
  assert.equal(ok.errors.length, 0);
  assert.equal(ok.config.bar.tiles.length, 3);

  const bad = parseConfig(JSON.stringify({
    bar: { edge: "right", tiles: ["clock", "unknown"] },
  }));
  assert.equal(bad.ok, true);
  assert.equal(bad.config.bar.edge, "right");
  assert.deepEqual(bad.config.bar.tiles, DEFAULT_TILES);
  assert.equal(bad.errors.length, 1);
  assert.equal(bad.errors[0].key, "bar.tiles");
});
