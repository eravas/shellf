// Colours from a wallpaper keep what docs/palette.md promises, whatever the picture: readable, state
// colours in their own hue, nothing but colours changed. Never compared with expected colours.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, copyFileSync, readdirSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { HARMONIES, LOCKED_CORRIDORS, buildPalette, contrast, curatedPath, extractChromaticPeaks, fingerprint, hexToOklch, hexToRgb, hueDist, isCurrent, oklchToHex, shiftLightness, withCurated, withPalette } from "../../model/palette.mjs";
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
// As many pixels as a real one has: a hue has to cover a little of it to count.
const seen = (pixels) => extractChromaticPeaks(Array.from({ length: 4096 }, (_, i) => pixels[i % pixels.length]));
const each = (f) => {
  for (const [name, pixels] of Object.entries(PICTURES)) {
    const found = seen(pixels);
    for (const harmony of HARMONIES) {
      const p = buildPalette(found, harmony);
      for (const s of ["light", "dark"]) f(p[s].color, `${name}, ${s}, ${harmony}`, p, s, harmony);
    }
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
  each((c, name, p, s) => {
    const at = (ink, on, min) => assert.ok(contrast(c[ink], c[on]) >= min - 0.01, `${name}: ${ink} on ${on} is ${contrast(c[ink], c[on]).toFixed(2)}, not ${min}`);
    for (const on of ["ground", "surface", "recess"]) {
      at("ink", on, 7);
      at("inkMuted", on, 4.5);
      for (const r of CHROMATIC) at(r, on, s === "light" ? LOCKED_CORRIDORS[r].lightMinRatio ?? 4.5 : 4.5);
    }
    at("wellInk", "well", 7);
    at("accent", "well", 3);   // a mark, not text: the active workspace, a selected row
    for (const r of ["accent", "alt", "critical"]) at(`${r}Ink`, r, 4.5);
  });
});
// An accent that is red itself pushes critical aside: up to hazard orange, down to crimson.
const ALLOWED = (r, s) => r === "critical" ? { min: 332, max: 46 } : (s === "light" && LOCKED_CORRIDORS[r].lightArc) || LOCKED_CORRIDORS[r];
test("state colours stay in their own hue: ok is green, an alarm is red or next to it, whatever the wallpaper", () => {
  each((c, name, p, s) => { for (const r of CHROMATIC) assert.ok(inside(hexToOklch(c[r]).H, ALLOWED(r, s), 4), `${name}: ${r} ${c[r]} at ${hexToOklch(c[r]).H.toFixed()}`); });
});
test("an alarm never looks like the accent", () => {
  for (let h = 0; h < 360; h += 5) for (const s of ["light", "dark"]) {
    const c = buildPalette(seen(around(h, 0.2)), "equilateral")[s].color, apart = hueDist(hexToOklch(c.critical).H, hexToOklch(c.accent).H);
    assert.ok(apart >= 20, `${s}, hue ${h}: ${c.critical} beside ${c.accent}, ${apart.toFixed()} apart`);
  }
});
const hues = (pixels, harmony) => { const c = buildPalette(seen(pixels), harmony).dark.color; return [hexToOklch(c.accent).H, hexToOklch(c.alt).H]; };
test("the accent is the picture's colour, also a small bright spot in a dull one", () => {
  assert.ok(hueDist(hues(PICTURES.blue, "equilateral")[0], 260) < 15 && hueDist(hues(PICTURES.green, "equilateral")[0], 145) < 15);
  const spot = around(250, 0.03, 60).concat(around(50, 0.17, 4));
  assert.ok(hueDist(hues(spot, "wallpaper-pair")[0], 50) < 15, `the lantern, not the night: ${hues(spot, "wallpaper-pair")[0].toFixed()}`);
});
test("the second colour follows the harmony", () => {
  const apart = ([a, b]) => hueDist(a, b);
  assert.ok(Math.abs(apart(hues(PICTURES.blue, "equilateral")) - 120) < 15, "a third of the wheel");
  const pair = hues(PICTURES["blue and orange"], "wallpaper-pair").map((h) => Math.min(hueDist(h, 260), hueDist(h, 50)));
  assert.ok(pair.every((d) => d < 15) && apart(hues(PICTURES["blue and orange"], "wallpaper-pair")) > 100, "both of the picture's");
  assert.deepEqual(hues(PICTURES.blue, "wallpaper-pair"), hues(PICTURES.blue, "equilateral"), "one colour only: a third of the wheel");
});
test("monochrome, asked for or because the picture is grey: colour only where it means something", () => {
  const grey = (c, name) => { for (const r of ROLES) if (!CHROMATIC.includes(r) && r !== "transparent" && r !== "criticalInk") assert.ok(hexToOklch(c[r]).C < 0.02, `${name}: ${r} ${c[r]}`); };
  each((c, name, p, s, harmony) => { if (harmony === "monochrome" || /^(black|white|grey),/.test(name)) grey(c, name); });
});
test("the same picture always gives the same colours; lighter keeps the hue", () => {
  const go = () => JSON.stringify(buildPalette(seen(PICTURES["random 5"]), "wallpaper-pair"));
  assert.equal(go(), go());
  const a = hexToOklch("#A5204F"), b = hexToOklch(shiftLightness("#A5204F", 0.1));
  assert.ok(Math.abs(b.L - a.L - 0.1) < 0.01 && hueDist(a.H, b.H) < 2);
});
test("a palette knows the picture, harmony and design it came from", () => {
  const made = { image: "/a.png", harmony: "equilateral", from: fingerprint("x"), curated: "" }, text = JSON.stringify({ generated: made });
  assert.ok(isCurrent(text, made));
  for (const other of [{ image: "/b.png" }, { harmony: "monochrome" }, { from: fingerprint("y") }, { curated: "1" }]) assert.ok(!isCurrent(text, Object.assign({}, made, other)));
  assert.ok(!isCurrent("{", made) && !isCurrent("", made) && !isCurrent("{}", made));
});

test("a curated theme: what it says is used as it is, the rest is the design's, and a mistake is named", () => {
  assert.deepEqual(["/w/a b.v2.png", "/w.d/noext", ""].map(curatedPath), ["/w/a b.v2-tokens.json", "/w.d/noext-tokens.json", ""]);
  assert.deepEqual(withCurated(raw, raw), raw, "a whole tokens.json");
  const out = withCurated(raw, { harmony: "x", schemes: { dark: { color: { accent: "#123456" } } } });
  assert.deepEqual(check(out), []);
  assert.equal(out.schemes.dark.color.accent, "#123456");
  out.schemes.dark.color.accent = raw.schemes.dark.color.accent;
  assert.deepEqual(out, raw, "nothing else differs");
  for (const [bad, where] of [[[], /object/], [{ shcemes: {} }, /shcemes/], [{ schemes: { dark: { color: { acent: "#123456" } } } }, /dark\.color\.acent/],
    [{ schemes: { light: { color: { ok: "green" } } } }, /light\.color\.ok/], [{ schemes: { light: { color: "#123456" } } }, /light\.color/], [{ schemes: { light: { color: { ok: null } } } }, /ok/]]) {
    assert.throws(() => withCurated(raw, bad), where);
  }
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
    assert.equal(run(pic, "--write", "--from", DESIGN, "--tokens", copy, "--harmony", "equilateral").status, 0);
    assert.ok(isCurrent(readFileSync(copy, "utf8"), { image: pic, harmony: "equilateral", from: fingerprint(readFileSync(DESIGN, "utf8")), curated: "" }));
    const good = readFileSync(tokens, "utf8");
    for (const a of [[bad, "--write"], [join(dir, "none.png"), "--write"], [pic, "--write", "--harmony", "loud"], ["--seed", "red", "--write"], []]) {
      const r = run(...a);
      assert.ok(r.status === 1 && r.stderr.trim().split("\n").length === 1, `${a}: ${r.status} ${r.stderr}`);
    }
    assert.equal(readFileSync(tokens, "utf8"), good, "a failure changes nothing");
    assert.deepEqual(readdirSync(dir).filter((f) => f.endsWith(".new")), [], "nothing half-written is left");
    assert.equal(spawnSync("node", [CLI, pic, "--write"], { env: Object.assign({}, process.env, { SHELLF_TOKENS: "" }) }).status, 1, "it must be told what to write");
    assert.equal(run("--seed", "#3A7D44", "--bg", "#1B2420", "--json").status, 0, "without a picture");
    // A theme of its own beside the picture.
    const theme = join(dir, "a b & #1 100%-tokens.json"), accent = (f) => JSON.parse(readFileSync(f, "utf8")).schemes.dark.color.accent;
    assert.equal(run(pic, "--save").status, 0);
    assert.equal(accent(theme), direct.schemes.dark.color.accent, "starts as the derived colours");
    const own = JSON.parse(readFileSync(theme, "utf8"));
    own.schemes.dark.color.accent = "#123456";
    writeFileSync(theme, JSON.stringify(own));
    assert.equal(run(pic, "--save").status, 1);
    assert.equal(accent(theme), "#123456", "never written over");
    assert.equal(run(pic, "--write", "--from", DESIGN, "--tokens", copy).status, 0);
    assert.equal(accent(copy), "#123456", "used instead of the derived ones");
    assert.equal(JSON.parse(run(pic, "--json").stdout).schemes.dark.color.accent, "#123456", "shown too");
    assert.equal(JSON.parse(run(pic, "--json", "--auto").stdout).schemes.dark.color.accent, direct.schemes.dark.color.accent, "unless told not to");
    writeFileSync(theme, '{ "schemes": ');
    const broken = run(pic, "--write", "--from", DESIGN, "--tokens", copy);
    assert.ok(broken.status === 1 && broken.stderr.includes(theme) && accent(copy) === "#123456", "a broken one is named and changes nothing");
    assert.equal(run("--monochrome", "--json").status, 0, "nor a colour");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
