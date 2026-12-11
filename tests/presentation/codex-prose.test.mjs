// What the Codex's pages say and which words they offer (codexProse.mjs). Sound: prose.test.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as P from "../../presentation/ui/prose.mjs";
import * as C from "../../presentation/ui/codexProse.mjs";
import * as network from "../../contract/network.mjs";
import * as bluetooth from "../../contract/bluetooth.mjs";
import * as theme from "../../contract/theme.mjs";
import * as wallpaper from "../../contract/wallpaper.mjs";
import * as bar from "../../contract/bar.mjs";

const says = (pages) => pages.map((p) => p.parts.map((x) => (typeof x === "string" ? x : `[${x.text}]`)).join(""));
const contract = (name, mod, input) => Object.assign({ name }, mod.derive(input));
const does = (pages, text) => { const w = P.wordsOf(pages).find((x) => x.text === text); return w && [w.c, w.act.id, w.act.arg ?? {}]; };
// Every word and option must be something the contract accepts right now.
const alive = (pages, ...cs) => { for (const w of P.wordsOf(pages).flatMap((x) => x.options ?? [x])) assert.ok(cs.find((c) => c.name === w.c).actions.some((a) => a === w.act && a.enabled), w.id); };

const net = (name, o) => Object.assign({ name, signal: 50, known: false, connected: false, auth: "psk", state: "" }, o);
const wifi = (o) => contract("network", network, Object.assign({ status: "ready", backend: "NetworkManager", connectivity: "Full", wifiEnabled: true, terminal: "ok", lastError: "",
  devices: [{ kind: "wifi", connected: true, ssid: "Home", signal: 72, interface: "wlan0" }],
  networks: [net("Home", { connected: true, known: true, signal: 72 }), net("Cafe", { auth: "open" }), net("Corp", { auth: "other" }), net("Old", { known: true }), net("Next", { signal: null })] }, o));

test("network: each one in reach is a word that does what can be done with it", () => {
  const c = wifi(), p = C.networkPage(c);
  assert.equal(says(p)[0], "This machine is [joined] to Home at 72 parts in the hundred. Wi-Fi is [on].");
  assert.match(says(p)[1], /^\[Cafe\], open to all, at 50; \[Corp\], set up in nmtui, at 50; \[Old\], known, at 50; \[Next\], by password\./);
  assert.deepEqual(["joined", "Cafe", "Corp", "Old", "on"].map((w) => does(p, w)[1]), ["disconnect", "join", "setup", "connect", "toggleWifi"]);
  assert.deepEqual(P.wordsOf(p).filter((w) => w.star).map((w) => w.star), ["Home", "Cafe", "Corp", "Old", "Next"]);
  alive(p, c);
});
test("network: off, busy, offline, broken", () => {
  assert.deepEqual(says(C.networkPage(wifi({ wifiEnabled: false, devices: [{ kind: "wifi" }], networks: [] }))), ["This machine is joined to nothing. Wi-Fi is [off].", "What is not on this page is done in [nmtui]."]);
  assert.match(says(C.networkPage(wifi({ networks: [net("Slow", { known: true, state: "Connecting" })] })))[1], /^Slow, being joined/);
  assert.match(says(C.networkPage(wifi({ connectivity: "Portal", lastError: "refused" })))[0], /sign in first\..*The last change failed: refused\.$/);
  assert.match(says(C.networkPage(wifi({ terminal: "absent" })))[2], /can’t be opened: no terminal/);
  assert.deepEqual(says(C.networkPage(contract("network", network, { status: "error", error: "no bus" }))), ["The network can’t be reached: no bus."]);
  assert.deepEqual(says(C.networkPage(contract("network", network, null))), ["The network has not answered yet."]);
});

const bt = (o) => contract("bluetooth", bluetooth, Object.assign({ status: "ready", enabled: true, adapterState: "Enabled", pairTool: "ok", pairToolName: "blueman-manager",
  devices: [{ address: "A", name: "Buds", paired: true, connected: true, battery: 80 }, { address: "B", name: "Keys", paired: true, connected: false, battery: null }] }, o));
test("bluetooth: devices connect and disconnect; off, they are only named", () => {
  const c = bt(), p = C.bluetoothPage(c);
  assert.deepEqual(says(p), ["Bluetooth is [on].", "[Buds] is connected, its charge at 80 parts in the hundred. [Keys] is paired, but not connected.", "To bind another, [pair] it."]);
  assert.deepEqual([does(p, "Buds"), does(p, "Keys")], [["bluetooth", "disconnect", { address: "A" }], ["bluetooth", "connect", { address: "B" }]]);
  alive(p, c);
  assert.match(says(C.bluetoothPage(bt({ enabled: false, adapterState: "Disabled" }))).join(), /is \[off\]\.,Buds is/);
  assert.match(says(C.bluetoothPage(bt({ enabled: false, adapterState: "Blocked" })))[0], /^Bluetooth is off: blocked by rfkill/);
  assert.deepEqual(says(C.bluetoothPage(contract("bluetooth", bluetooth, { status: "absent" }))), ["There is no Bluetooth adapter."]);
  assert.match(says(C.bluetoothPage(contract("bluetooth", bluetooth, { status: "gone" })))[0], /is gone/);
});

test("illumination: light or dark, and the wallpaper among its folder's", () => {
  const th = contract("theme", theme, { scheme: "light", palette: { mode: "wallpaper", lastError: "" } });
  const wp = (o) => contract("wallpaper", wallpaper, Object.assign({ status: "ready", dir: "/w", images: ["a.png", "b.png", "c.png"], current: "b.png" }, o));
  const w = wp(), p = C.illuminationPage(th, w);
  assert.deepEqual(says(p), ["The page is [light], in colours made from the wallpaper. Other programs follow it.", "On the wall hangs [b]."]);
  assert.deepEqual(P.wordsOf(p)[1].options.map((o) => o.text), ["a", "c"]);
  alive(p, th, w);
  assert.equal(says(C.illuminationPage(th, wp({ images: ["a.png"], current: "a.png" })))[1], "On the wall hangs a.");
  assert.equal(says(C.illuminationPage(th, wp({ images: [] })))[1], "There are no pictures in /w.");
  assert.equal(says(C.illuminationPage(th, wp({ status: "unavailable", error: "awww is missing" })))[1], "The wallpaper can’t be reached: awww is missing. [Try again].");
});

test("binding: the edge is a choice of the other three, and says when the config differs", () => {
  const c = contract("bar", bar, { edge: "top", configured: "top", lastError: "" }), p = C.bindingPage(c);
  assert.equal(says(p)[0], "The bar is bound to the [top] edge of the screen.");
  assert.deepEqual(P.wordsOf(p)[0].options.map((o) => o.text), ["left", "right", "bottom"]);
  alive(p, c);
  assert.match(says(C.bindingPage(contract("bar", bar, { edge: "top", configured: "left", lastError: "disk full" })))[0], /says left;.*not be remembered: disk full/);
});

test("almanac and colophon have nothing to type, so every key stays the Codex's", () => {
  assert.equal(says(C.almanacPage("2026-12-31", "the last day"))[0], "Today is the last day, day 365 of the year, with none to come.");
  assert.match(says(C.almanacPage("2028-03-01", "x"))[0], /day 61 of the year, with 305 to come/);
  assert.match(says(C.almanacPage("", ""))[0], /not answered/);
  const pages = C.almanacPage("2026-12-11", "x").concat(C.colophonPage({ display: "A", ui: "B", mono: "C" }));
  assert.equal(P.press(P.START, "", "q", P.wordsOf(pages)), null);
});

test("digits turn the page unless a word starts with them or the page has a level", () => {
  const some = [{ id: "a", text: "2nd floor", kind: "do" }];
  assert.equal(P.press(P.START, "", "3", some), null);
  assert.equal(P.press(P.START, "", "2", some).s.at, "a");
  assert.notEqual(P.press(P.START, "", "3", [{ id: "l", text: "40", kind: "level", hi: 100 }]), null);
});
