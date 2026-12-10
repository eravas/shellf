// Colours from a wallpaper keep what docs/palette.md promises, whatever the picture: readable, state
// colours in their own hue, nothing but colours changed. Never compared with expected colours.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, copyFileSync, readdirSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { HARMONIES, LOCKED_CORRIDORS, buildPalette, clusterWallpaper, contrast, fingerprint, hexToOklch, hexToRgb, hueDist, isCurrent, oklchToHex, shiftLightness, withPalette } from "../../model/palette.mjs";
import { ROLES, check } from "../../presentation/ui/tokens.mjs";
import { encodePng } from "../../scripts/lib/png.mjs";

const DESIGN = fileURLToPath(new URL("../../presentation/ui/tokens.json", import.meta.url));
const CLI = fileURLToPath(new URL("../../model/lib/gen-wallpaper-tokens.mjs", import.meta.url));
const raw = JSON.parse(readFileSync(DESIGN, "utf8"));
let seed = 7;
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const around = (h, c, n = 64) => Array.from({ length: n }, (_, i) => Object.values(hexToRgb(oklchToHex(0.15 + 0.75 * i / n, c, h))));
const PICTURES = { black: [[0, 0, 0]], white: [[255, 255, 255]], grey: around(0, 0), red: around(20, 0.2), green: around(145, 0.18), blue: around(260, 0.2), yellow: around(100, 0.17), "blue and orange": around(260, 0.2).concat(around(50, 0.2)) };
for (let i = 0; i < 60; i++) PICTURES[`random ${i}`] = Array.from({ length: 1 + Math.floor(rnd() * 80) }, () => [0, 0, 0].map(() => Math.floor(rnd() * 256)));
const each = (f) => {
  let n = 0;
  for (const [name, pixels] of Object.entries(PICTURES)) {
    const harmony = HARMONIES[n++ % HARMONIES.length], p = buildPalette(clusterWallpaper(pixels), harmony);
    for (const s of ["light", "dark"]) f(p[s].color, `${name}, ${s}, ${harmony}`, p);
  }
};
const CHROMATIC = Object.keys(LOCKED_CORRIDORS);
const inside = (h, { min, max }, slack) => hueDist(h, min) <= slack || hueDist(h, max) <= slack || (min <= max ? h >= min && h <= max : h >= min || h <= max);

test("any picture gives every role, and valid tokens in which only colours differ", () => {
  each((c, name, p) => {
    assert.deepEqual(Object.keys(c).sort(), ROLES.slice().sort(), name);
    const out = withPalette(raw, p), strip = (t) => Object.assign({}, t, { schemes: 0 });
    assert.deepEqual(check(out), [], name);
    assert.deepEqual(strip(out), strip(raw));
  });
});
test("everything written is readable on everything it is written on", () => {
  each((c, name) => {
    const at = (ink, on, min) => assert.ok(contrast(c[ink], c[on]) >= min - 0.01, `${name}: ${ink} on ${on} is ${contrast(c[ink], c[on]).toFixed(2)}, not ${min}`);
    for (const on of ["ground", "surface", "recess"]) {
      at("ink", on, 7);
      at("inkMuted", on, 4.5);
      for (const r of CHROMATIC) at(r, on, 4.5);
    }
    at("wellInk", "well", 7);
    for (const r of ["accent", "alt", "critical"]) at(`${r}Ink`, r, 4.5);
  });
});
test("state colours stay in their own hue: an alarm is red, ok is green, whatever the wallpaper", () => {
  each((c, name) => { for (const r of CHROMATIC) assert.ok(inside(hexToOklch(c[r]).H, LOCKED_CORRIDORS[r], 4), `${name}: ${r} ${c[r]} at ${hexToOklch(c[r]).H.toFixed()}`); });
});
test("the accent follows the picture, the second colour follows the harmony", () => {
  const hues = (p, harmony) => { const c = buildPalette(clusterWallpaper(PICTURES[p]), harmony).dark.color; return [hexToOklch(c.accent).H, hexToOklch(c.alt).H]; };
  assert.ok(hueDist(hues("blue", "triadic")[0], 260) < 12 && hueDist(hues("green", "triadic")[0], 145) < 12);
  for (const [harmony, apart] of [["complementary", 180], ["triadic", 120], ["analogous", 35], ["split-comp", 150]]) {
    const [a, b] = hues("green", harmony);
    assert.ok(Math.abs(hueDist(a, b) - apart) < 8, `${harmony}: ${hueDist(a, b).toFixed()} apart`);
  }
});
test("the same picture always gives the same colours; lighter keeps the hue", () => {
  const go = () => JSON.stringify(buildPalette(clusterWallpaper(PICTURES["random 5"]), "split-comp"));
  assert.equal(go(), go());
  const a = hexToOklch("#A5204F"), b = hexToOklch(shiftLightness("#A5204F", 0.1));
  assert.ok(Math.abs(b.L - a.L - 0.1) < 0.01 && hueDist(a.H, b.H) < 2);
});
test("a palette knows the picture, harmony and design it came from", () => {
  const made = { image: "/a.png", harmony: "triadic", from: fingerprint("x") }, text = JSON.stringify({ generated: made });
  assert.ok(isCurrent(text, made));
  for (const other of [{ image: "/b.png" }, { harmony: "analogous" }, { from: fingerprint("y") }]) assert.ok(!isCurrent(text, Object.assign({}, made, other)));
  assert.ok(!isCurrent("{", made) && !isCurrent("", made) && !isCurrent("{}", made));
});

const decoder = ["magick", "convert", "ffmpeg"].some((b) => !spawnSync(b, ["-version"], { stdio: "ignore" }).error);
test("the script: shows, writes tokens.json whole, and leaves it alone when it can't", { skip: decoder ? false : "no image decoder here" }, () => {
  const dir = mkdtempSync(join(tmpdir(), "palette-"));
  try {
    const pic = join(dir, "a b & #1 100%.png"), tokens = join(dir, "tokens.json"), bad = join(dir, "bad.png");
    writeFileSync(pic, encodePng(64, 64, (x, y) => [40, 90, 255].map((v) => Math.round(v * (0.3 + 0.7 * ((x + y) / 126)))).concat([255])));
    writeFileSync(bad, "not a picture");
    copyFileSync(DESIGN, tokens);
    const run = (...a) => spawnSync("node", [CLI, ...a], { encoding: "utf8", env: Object.assign({}, process.env, { SHELLF_TOKENS: tokens }) });
    const before = readFileSync(tokens, "utf8");
    assert.equal(run(pic).status, 0);
    assert.equal(readFileSync(tokens, "utf8"), before, "showing writes nothing");
    assert.equal(run(pic, "--write").status, 0);
    const direct = JSON.parse(readFileSync(tokens, "utf8"));
    assert.deepEqual(check(direct), []);
    assert.ok(direct.schemes.dark.color.accent !== raw.schemes.dark.color.accent && direct.generated === undefined, "in place");
    const copy = join(dir, "copy.json");
    assert.equal(run(pic, "--write", "--from", DESIGN, "--tokens", copy, "--harmony", "triadic").status, 0);
    assert.ok(isCurrent(readFileSync(copy, "utf8"), { image: pic, harmony: "triadic", from: fingerprint(readFileSync(DESIGN, "utf8")) }));
    const good = readFileSync(tokens, "utf8");
    for (const a of [[bad, "--write"], [join(dir, "none.png"), "--write"], [pic, "--write", "--harmony", "loud"], ["--seed", "red", "--write"], []]) {
      const r = run(...a);
      assert.ok(r.status === 1 && r.stderr.trim().split("\n").length === 1, `${a}: ${r.status} ${r.stderr}`);
    }
    assert.equal(readFileSync(tokens, "utf8"), good, "a failure changes nothing");
    assert.deepEqual(readdirSync(dir).filter((f) => f.endsWith(".new")), [], "nothing half-written is left");
    assert.equal(spawnSync("node", [CLI, pic, "--write"], { env: Object.assign({}, process.env, { SHELLF_TOKENS: "" }) }).status, 1, "it must be told what to write");
    assert.equal(run("--seed", "#3A7D44", "--bg", "#1B2420", "--json").status, 0, "without a picture");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
