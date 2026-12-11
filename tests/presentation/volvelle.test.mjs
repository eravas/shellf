// The Bluetooth volvelle's geometry (presentation/ui/bluetoothVolvelle.mjs) and the plates' keyboard steps.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as V from "../../presentation/ui/bluetoothVolvelle.mjs";
import { stepName } from "../../presentation/ui/stepper.mjs";

const dev = (name, connected = false) => ({ name, address: name, connected });

test("devices keep their place whatever order BlueZ lists them in; over eight, connected ones stay", () => {
  const a = ["Sony", "corne", "MX", "Pixel"].map((n) => dev(n));
  const names = (l) => V.visibleDevices(l).map((d) => d.name);
  assert.deepEqual(names(a), ["corne", "MX", "Pixel", "Sony"]);
  assert.deepEqual(names([...a].reverse()), names(a));
  const many = Array.from({ length: 12 }, (_, i) => dev(`d${String(i).padStart(2, "0")}`, i === 11));
  assert.equal(V.visibleDevices(many).length, 8);
  assert.ok(names(many).includes("d11"));
  assert.deepEqual(V.visibleDevices(null), []);
});

test("the disc turns the short way", () => {
  assert.equal(V.turnTo(0, 288), -72);
  assert.equal(V.turnTo(-72, 0), 0);
  assert.equal(V.turnTo(350, 10), 370);
  for (let f = -720; f <= 720; f += 45) for (let t = 0; t < 360; t += 45) {
    const to = V.turnTo(f, t);
    assert.ok(Math.abs(to - f) <= 180);
    assert.equal((((to - t) % 360) + 360) % 360, 0);
  }
});

test("names stay in the ring, off the disc and the pointer, and off each other", () => {
  for (const size of [252, 460]) {
    const r = V.radii(size), h = 16, c = size / 2;
    assert.ok(r.winAt - r.win > r.rivet && r.winAt + r.win < r.disc, "window clear of rivet and edge");
    for (let n = 1; n <= 8; n++) {
      const boxes = [];
      for (let i = 0; i < n; i++) {
        const l = V.labelAt(i, n, size, h);
        assert.ok(l.width >= 24, `${size}/${n}/${i}: ${l.width}`);
        for (const sx of [-1, 1]) for (const sy of [-1, 1])
          assert.ok(Math.hypot(l.x + sx * l.width / 2 - c, l.y + sy * h / 2 - c) <= r.ring, "in the ring");
        const nx = Math.max(0, Math.abs(l.x - c) - l.width / 2), ny = Math.max(0, Math.abs(l.y - c) - h / 2);
        assert.ok(Math.hypot(nx, ny) >= r.disc + r.tab - 0.01, "off the disc and pointer");
        for (const b of boxes) assert.ok(Math.abs(b.x - l.x) >= (b.width + l.width) / 2 || Math.abs(b.y - l.y) >= h, "no overlap");
        boxes.push(l);
      }
    }
  }
});

test("a click finds its sector or the disc", () => {
  const at = (deg, d) => V.sectorAt(126 + d * Math.sin(deg * Math.PI / 180), 126 - d * Math.cos(deg * Math.PI / 180), 5, 252);
  for (let i = 0; i < 5; i++) for (const off of [-30, 0, 30]) assert.equal(at(i * 72 + off, 100), i);
  assert.equal(at(10, 20), "disc");
  assert.equal(at(10, 125), -1);
});

test("stepName: through, off either end, and round", () => {
  const n = ["a", "b", "c"];
  assert.deepEqual(["", "a", "b", "c"].map((s) => stepName(n, s, 1, false)), ["a", "b", "c", ""]);
  assert.deepEqual(["", "a", "c"].map((s) => stepName(n, s, -1, false)), ["c", "", "b"]);
  assert.equal(stepName(n, "c", 1, true), "a");
  assert.equal(stepName(n, "gone", 1, true), "a");
  assert.equal(stepName([], "", 1, true), "");
});
