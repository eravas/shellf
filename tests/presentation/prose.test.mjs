// The Codex's prose pages: typing a word and using it (presentation/ui/prose.mjs), what the Sound
// page says (soundProse.mjs), and the quadrant's geometry (quadrant.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import * as P from "../../presentation/ui/prose.mjs";
import { soundPage } from "../../presentation/ui/soundProse.mjs";
import * as Q from "../../presentation/ui/quadrant.mjs";
import * as volume from "../../contract/volume.mjs";

const level = (o = {}) => Object.assign({ status: "ready", backend: "pipewire", percent: 60, muted: false, sink: "Speakers", sinkName: "a", lastError: "", mixer: "ok",
  devices: [{ name: "a", description: "Speakers" }, { name: "b", description: "Headphones" }, { name: "c", description: "HDMI" }] }, o);
const contract = (name, o) => Object.assign({ name }, volume.derive(level(o), { step: 5 }));
const page = (v = {}, m = {}) => soundPage(contract("volume", v), contract("microphone", Object.assign({ percent: 47, sink: "Webcam", devices: [] }, m)));
const says = (paras) => paras.map((p) => p.parts.map((x) => (typeof x === "string" ? x : `[${x.text}]`)).join(""));
// Types letters and <Keys>; returns the last state and everything it did.
function play(words, keys, s = P.START) {
  const did = [];
  let last = null;
  for (const m of keys.matchAll(/<(\w+)>|(.)/g)) {
    last = P.press(s, m[1] ?? "", m[2] ?? "", words);
    if (last) { s = last.s; if (last.run) did.push(last.run); }
  }
  return { s, did, last };
}

test("the page says what is, with a word for everything that can be changed", () => {
  assert.deepEqual(says(page()), ["Sound is [playing] at [60] parts in the hundred, through [Speakers].",
    "The microphone is [listening] at [47] parts in the hundred, through Webcam.", "To set one apart from the rest, open the [mixer]."]);
  assert.match(says(page({ muted: true }, { muted: true })).join(), /Sound is \[silenced\], set at \[60\].*microphone is \[closed\], set at/);
});

test("failures are said, never blank; nothing dead is offered", () => {
  assert.deepEqual(says(page({ status: "absent" }, { status: "loading" })).slice(0, 2), ["There is nothing here to play sound through.", "The microphone has not answered yet."]);
  const e = page({ status: "error", error: "wpctl failed", mixer: "absent" });
  assert.equal(says(e)[0], "Sound can’t be read: wpctl failed. [Try again].");
  assert.match(says(e)[2], /no mixer .*not installed\.$/);
  assert.match(says(page({ lastError: "refused" }))[0], /The last change failed: refused\.$/);
});

test("typing narrows down to one word, which Enter uses", () => {
  const w = P.wordsOf(page());
  assert.equal(play(w, "m").s.at, "mixer");
  assert.deepEqual(play(w, "play<Enter>").did.map((r) => [r.word.id, r.go]), [["volume.mute", true]]);
  const two = [{ id: "a", text: "Head one", kind: "do" }, { id: "b", text: "Headset", kind: "do" }];
  assert.deepEqual(["H", "head", "heads", "head o"].map((k) => play(two, k).s.at), ["", "", "b", "a"]);
  assert.deepEqual(two.map((x) => P.lit(play(two, "hea").s, x, two)), [3, 3]);
  assert.deepEqual(two.map((x) => P.lit(play(two, "heads").s, x, two)), [0, 7]);
  assert.deepEqual(play(two, "head<Enter>").did, []);                  // not decided yet
  assert.equal(play(two, "hexad").s.typed, "head");                     // a wrong letter is dropped
  assert.equal(play(two, "heads<Back>").s.at, "");
});

test("words that read the same: the first, and Tab for the other", () => {
  const w = P.wordsOf(page({}, { percent: 60 }));
  assert.equal(play(w, "60").s.at, "volume.level");
  assert.equal(play(w, "60<Tab>").s.at, "microphone.level");
  assert.equal(play(w, "60<Tab><Tab>").s.at, "volume.level");
  assert.equal(play(w, "<Tab><Tab>").s.at, "volume.level");             // nothing typed: every word in turn
});

test("inside a level: arrows step, a number is typed, nothing above the most", () => {
  const w = P.wordsOf(page());
  assert.deepEqual(play(w, "60<Enter><Up><Down>").did.map((r) => r.step), [1, -1]);
  const r = play(w, "60<Enter>045<Enter>");
  assert.deepEqual([r.did[0].word.id, r.did[0].set, r.s.inside, r.s.at], ["volume.level", 45, "", "volume.level"]);
  assert.equal(play(w, "60<Enter>101").s.entry, "10");
  assert.equal(play(w, "60<Enter>x5<Back>").s.entry, "");
  assert.deepEqual(play(w, "60<Enter><Enter>").did, []);
});

test("inside a choice: its options are typed the same way", () => {
  const w = P.wordsOf(page());
  const r = play(w, "sp<Enter>hea<Enter>");
  assert.deepEqual([r.did[0].word.act.arg, r.s.inside, r.s.at], [{ name: "b" }, "", "volume.device"]);
  assert.equal(play(w, "sp<Enter>h").s.at, "");
  assert.equal(play(w, "sp<Enter><Down><Down>").s.at, "volume.to.c");
});

test("Esc goes back one step at a time, then is the Codex's; Up and Down turn its chapters", () => {
  const w = P.wordsOf(page());
  const r = play(w, "60<Enter>4<Escape><Escape><Escape>");
  assert.deepEqual(r.s, P.START);
  assert.equal(P.press(P.START, "Escape", "", w), null);
  assert.equal(P.press(P.START, "Up", "", w), null);
  assert.notEqual(P.press(P.START, "", "q", w), null);                  // a letter is always typing
});

test("settle: a word that changed or went takes what was typed with it", () => {
  const typed = play(P.wordsOf(page()), "6").s;
  assert.deepEqual(P.settle(typed, P.wordsOf(page({ percent: 55 }))), Object.assign({}, P.START, { at: "volume.level" }));
  const inside = play(P.wordsOf(page()), "sp<Enter>").s;
  assert.deepEqual(P.settle(inside, P.wordsOf(page({ devices: [] }))), P.START);
  assert.equal(P.settle(P.START, P.wordsOf(page())), P.START);
});

test("units: a full stop stays with its word, a word of several knows its place", () => {
  const u = P.units(["through ", { id: "d", text: "Built-in Audio" }, ". End"]);
  assert.deepEqual(u.map((x) => x.segs.map((g) => g.text).join("|")), ["through", "Built-in", "Audio|.", "End"]);
  assert.deepEqual([u[1].gapIn, u[2].segs[0].from, u[2].gapIn], ["d", 9, ""]);
});

test("quadrant: a point on an arm reads that arm's value, on its own scale", () => {
  const size = 400, r = Q.radii(size);
  for (const [band, d] of [["volume", r.limb - 5], ["microphone", r.inner - 5]]) for (const p of [0, 25, 50, 99, 100]) {
    const a = -Q.turn(p) * Math.PI / 180, x = r.m + Math.cos(a) * d, y = size - r.m - Math.sin(a) * d;
    assert.deepEqual([Q.percentAt(x, y, size), Q.bandAt(x, y, size)], [p, band]);
  }
  assert.equal(Q.bandAt(r.m + 2, size - r.m - 2, size), "");
  assert.deepEqual([Q.percentAt(size, size, size), Q.percentAt(0, 0, size)], [0, 100]);
});
