import { test } from "node:test";
import assert from "node:assert/strict";
import { parseStat, cpuPercent, memPercent, diskPercent } from "../../model/metrics.mjs";
import * as system from "../../contract/system.mjs";
import * as bluetooth from "../../contract/bluetooth.mjs";

test("cpu: use between two readings, iowait counts as idle; nothing from one or from garbage", () => {
  const a = parseStat("cpu  100 0 50 800 50 0 0 0 0 0\ncpu0 1 1 1 1\n");
  assert.deepEqual(a, { busy: 150, total: 1000 });
  const b = parseStat("cpu  150 0 75 850 75 0 0 0 0 0\n");
  assert.equal(cpuPercent(a, b), 50);
  assert.equal(cpuPercent(null, b), null);
  assert.equal(cpuPercent(b, b), null);
  assert.equal(parseStat("intr 1"), null);
  assert.equal(parseStat("cpu  x y z w"), null);
});

test("memory from MemAvailable; disk from df's own figure", () => {
  assert.equal(memPercent("MemTotal:       8000 kB\nMemFree: 100 kB\nMemAvailable:   6000 kB\n"), 25);
  assert.equal(memPercent("MemTotal: 8000 kB"), null);
  assert.equal(diskPercent("Filesystem 1024-blocks Used Available Capacity Mounted on\n/dev/mapper/root 100 42 58  42% /\n"), 42);
  assert.equal(diskPercent("df: /: no"), null);
});

test("system contract: one action, the switch; a reading error shows", () => {
  const c = system.derive({ expanded: false, error: "" });
  assert.deepEqual([c.state, c.level, c.actions.map((a) => a.id)], ["collapsed", "normal", ["toggle"]]);
  assert.equal(system.derive({ expanded: true, cpu: 3, error: "" }).detail.cpu, 3);
  assert.equal(system.derive({ expanded: true, error: "x" }).level, "notice");
});

test("bluetooth: an adapter that went away is critical, one that never was is absent", () => {
  assert.deepEqual([bluetooth.derive({ status: "gone" }).state, bluetooth.derive({ status: "gone" }).level], ["gone", "critical"]);
  assert.deepEqual([bluetooth.derive({ status: "absent" }).state, bluetooth.derive({ status: "absent" }).level], ["absent", "normal"]);
});
