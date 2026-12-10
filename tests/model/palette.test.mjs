// A palette from any picture keeps what the design promises: everything stays readable, roles stay
// apart, only colours change. Checked on made-up pictures, never against expected colours.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { paletteTokens, toLch, toHex, contrast, isCurrent, fingerprint } from "../../model/palette.mjs";
import { check } from "../../presentation/ui/tokens.mjs";

const raw = JSON.parse(readFileSync(new URL("../../presentation/ui/tokens.json", import.meta.url), "utf8"));
let seed = 7;
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const hex = () => `#${Array.from({ length: 6 }, () => Math.floor(rnd() * 16).toString(16)).join("")}`;
const around = (h, c, n = 32) => Array.from({ length: n }, (_, i) => toHex({ l: 0.15 + 0.75 * i / n, c, h }));
const PICTURES = { black: ["#000000"], white: ["#ffffff"], grey: around(0, 0), red: around(20, 0.2), green: around(145, 0.18), blue: around(260, 0.2), yellow: around(100, 0.17), pink: around(0, 0.15) };
for (let i = 0; i < 60; i++) PICTURES[`random ${i}`] = Array.from({ length: 1 + Math.floor(rnd() * 64) }, hex);

test("OKLCH round trip; a colour no screen has keeps its lightness and hue", () => {
  for (let i = 0; i < 200; i++) { const h = hex().toUpperCase(); assert.equal(toHex(toLch(h)), h); }
  const k = toLch(toHex({ l: 0.7, c: 0.5, h: 150 }));
  assert.ok(Math.abs(k.l - 0.7) < 0.02 && Math.abs(k.h - 150) < 6);
});
test("any picture gives valid tokens in which only colours differ", () => {
  for (const [name, colors] of Object.entries(PICTURES)) {
    const out = paletteTokens(raw, colors, { image: name });
    assert.deepEqual(check(out), [], name);
    const strip = (t) => { const c = JSON.parse(JSON.stringify(t)); delete c.schemes; delete c.generated; return c; };
    assert.deepEqual(strip(out), strip(raw));
  }
});
test("text is readable on what it is written on, in both schemes, whatever the picture", () => {
  for (const [name, colors] of Object.entries(PICTURES)) {
    for (const [s, { color: c }] of Object.entries(paletteTokens(raw, colors, {}).schemes)) {
      for (const [ink, on, min] of [["ink", "ground", 7], ["ink", "surface", 7], ["ink", "recess", 7], ["inkMuted", "surface", 4.5], ["wellInk", "well", 7], ["accentInk", "accent", 4.5], ["altInk", "alt", 4.5], ["criticalInk", "critical", 4.5]]) {
        const was = raw.schemes[s].color;
        assert.ok(contrast(c[ink], c[on]) >= Math.min(min, contrast(was[ink], was[on])) - 0.02, `${name} ${s}: ${ink} on ${on} ${contrast(c[ink], c[on]).toFixed(2)}`);
      }
    }
  }
});
test("an alarm stays red, ok stays green, and the accent can't be taken for an alarm", () => {
  const apart = (a, b) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };
  for (const [name, colors] of Object.entries(PICTURES)) {
    for (const s of ["light", "dark"]) {
      const c = paletteTokens(raw, colors, {}).schemes[s].color, was = raw.schemes[s].color, h = (x) => toLch(x).h;
      assert.ok(apart(h(c.critical), h(was.critical)) < 12 && apart(h(c.ok), h(was.ok)) < 12, `${name} ${s}`);
      assert.ok(apart(h(c.accent), h(c.critical)) > 20, `${name} ${s}: accent ${c.accent} critical ${c.critical}`);
    }
  }
});
test("the accent follows a picture of one hue; a grey one keeps the design's", () => {
  const h = (p) => toLch(paletteTokens(raw, PICTURES[p], {}).schemes.dark.color.accent).h;
  assert.ok(Math.abs(h("blue") - 260) < 12);
  assert.ok(Math.abs(h("green") - 145) < 12);
  assert.ok(Math.abs(h("grey") - toLch(raw.schemes.dark.color.accent).h) < 5);
});
test("no colours, no palette; a palette knows the picture and design it came from", () => {
  assert.equal(paletteTokens(raw, [], {}), null);
  assert.equal(paletteTokens(raw, ["nonsense"], {}), null);
  const made = { image: "/a.png", from: fingerprint("x") }, text = JSON.stringify(paletteTokens(raw, ["#123456"], made));
  assert.ok(isCurrent(text, made));
  assert.ok(!isCurrent(text, { image: "/b.png", from: made.from }) && !isCurrent(text, { image: "/a.png", from: fingerprint("y") }) && !isCurrent("{", made));
});
