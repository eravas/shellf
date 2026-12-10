// Network plate placement (presentation/ui/astrolabe.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { layout } from "../../presentation/ui/astrolabe.mjs";

const measure = (s) => s.length * 6 + 2;
const H = 13;
const hit = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const net = (name, signal, connected = false) => ({ name, signal, connected });

function verify(nets, size) {
  const out = layout(nets, "", size, size, measure, H);
  assert.equal(out.length, Math.min(6, nets.length), `all placed: ${JSON.stringify(nets.map((n) => n.name))}`);
  const hub = { x: size / 2 - 15, y: size / 2 - 15, width: 30, height: 30 };
  out.forEach((a, i) => {
    const l = a.label;
    assert.ok(l.x >= 0 && l.y >= 0 && l.x + l.width <= size && l.y + l.height <= size, "label on the plate");
    assert.ok(!hit(l, hub), "label clear of the hub");
    out.forEach((b, j) => {
      if (i !== j) assert.ok(!hit(l, { x: b.x - 6, y: b.y - 6, width: 12, height: 12 }), "label clear of other stars");
      if (i < j) assert.ok(!hit(l, b.label), `labels overlap: ${a.net.name} / ${b.net.name}`);
    });
  });
  return out;
}

test("labels never overlap: 2000 random scans, names up to 32 characters, both plate sizes", () => {
  let seed = 7;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  for (let i = 0; i < 2000; i++) {
    const nets = Array.from({ length: 1 + rnd(8) }, (_, k) =>
      net(Array.from({ length: 1 + rnd(32) }, () => String.fromCharCode(97 + rnd(26))).join(""), rnd(101), k === 0));
    verify(nets, i % 2 ? 252 : 216);
  }
});

test("worst cases: same name, same signal, longest names", () => {
  verify(Array.from({ length: 6 }, () => net("W".repeat(32), 100)), 252);
  verify(Array.from({ length: 6 }, () => net("W".repeat(32), 0)), 216);
  assert.deepEqual(layout(null, "", 252, 252, measure, H), []);
});

test("a reordered scan moves nothing; the connected network is active", () => {
  const nets = [net("Home", 80, true), net("Cafe", 40), net("Office", 60), net("Attic", 60)];
  const at = (l) => Object.fromEntries(verify(l, 252).map((p) => [p.net.name, [p.x, p.y]]));
  assert.deepEqual(at(nets), at([...nets].reverse()));
  assert.deepEqual(layout(nets, "", 252, 252, measure, H).filter((p) => p.active).map((p) => p.net.name), ["Home"]);
});
