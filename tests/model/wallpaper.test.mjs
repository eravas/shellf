// The wallpaper switcher's pure rules (model/wallpaper.mjs) and its contract
// (contract/wallpaper.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import * as W from "../../model/wallpaper.mjs";
import { derive, stem } from "../../contract/wallpaper.mjs";
import { validate } from "../../contract/shape.mjs";

test("isImage: by extension, case-insensitive; hidden files and others are not", () => {
  for (const n of ["a.png", "B.JPG", "c.jpeg", "d.webp", "e.gif", "f.Avif"]) assert.equal(W.isImage(n), true, n);
  for (const n of [".hidden.png", "notes.txt", "png", "", "a.", null, "dir.png/"]) assert.equal(W.isImage(n), false, String(n));
});

test("sortImages: by name, case-insensitive, numbers as numbers; non-images dropped", () => {
  assert.deepEqual(W.sortImages(["wall10.png", "Wall2.jpg", "readme.md", "forest.jpg", "wall1.png", "Alps.png"]),
    ["Alps.png", "forest.jpg", "wall1.png", "Wall2.jpg", "wall10.png"]);
  assert.deepEqual(W.sortImages(["b.png", "a07.png", "a7.png"]), ["a7.png", "a07.png", "b.png"]);
  assert.deepEqual(W.sortImages([]), []);
});

test("choose: the saved one while it exists, else the first by name", () => {
  assert.equal(W.choose(["a.png", "b.png"], "b.png"), "b.png");
  assert.equal(W.choose(["a.png", "b.png"], "gone.png"), "a.png");
  assert.equal(W.choose(["a.png"], ""), "a.png");
  assert.equal(W.choose([], "a.png"), "");
});

test("resolveDir: config (with ~), else XDG_CONFIG_HOME, else ~/.config", () => {
  assert.equal(W.resolveDir("", { HOME: "/h" }), "/h/.config/shellf/wallpapers");
  assert.equal(W.resolveDir("", { HOME: "/h", XDG_CONFIG_HOME: "/x" }), "/x/shellf/wallpapers");
  assert.equal(W.resolveDir("~/Pictures/walls", { HOME: "/h" }), "/h/Pictures/walls");
  assert.equal(W.resolveDir("/srv/walls", { HOME: "/h" }), "/srv/walls");
  assert.equal(W.resolveDir("/srv/walls", { HOME: "/h", SHELLF_WALLPAPER_DIR: "/t/w" }), "/t/w");
});

test("imgArgv: transition, seconds, resize, and -- before the path", () => {
  assert.deepEqual(W.imgArgv("/w/-odd.png", { transition: "fade", durationMs: 1500, resize: "crop" }),
    ["awww", "img", "--transition-type", "fade", "--transition-duration", "1.5", "--resize", "crop", "--", "/w/-odd.png"]);
});

test("parseQuery, showing, clearArgv and showingColor: what each output displays (awww 0.12.1's format)", () => {
  const q = ": eDP-1: 1920x1080, scale: 1, currently displaying: image: /w/a.png\n: HDMI-A-1: 2560x1440, scale: 1, currently displaying: color: 000000\n";
  assert.deepEqual(W.parseQuery(q), [{ output: "eDP-1", image: "/w/a.png", color: "" }, { output: "HDMI-A-1", image: "", color: "000000" }]);
  assert.equal(W.showing(W.parseQuery(q), "/w/a.png"), false);
  assert.equal(W.showing(W.parseQuery(": eDP-1: 1920x1080, scale: 1, currently displaying: image: /w/a.png"), "/w/a.png"), true);
  assert.equal(W.showingColor(W.parseQuery(": eDP-1: 1920x1080, scale: 1, currently displaying: color: 000000"), "000000"), true);
  assert.equal(W.showingColor(W.parseQuery(q), "000000"), false);
  assert.deepEqual(W.clearArgv(), ["awww", "clear", "000000"]);
  assert.equal(W.parseQuery(""), null);
  assert.equal(W.showing(null, "/w/a.png"), false);
});

test("state file round-trips; garbage reads as no selection", () => {
  assert.equal(W.parseState(W.stateText("forest.jpg")), "forest.jpg");
  for (const bad of ["", "{", "[]", '{"current": 3}']) assert.equal(W.parseState(bad), "");
});

test("describeFailure: missing program, daemon down, timeout, other", () => {
  assert.equal(W.describeFailure({ code: 127, err: "awww: not installed\n" }), "awww is not installed");
  assert.equal(W.describeFailure({ code: 1, err: `Error: "Socket file '/run/user/1000/wayland-1-awww-daemon.sock' not found. Make sure awww-daemon is running, and that..."` }), "awww-daemon is not running");
  assert.equal(W.describeFailure({ timedOut: true }), "awww: no answer in time");
  assert.equal(W.describeFailure({ code: 2, err: "error: invalid value 'x' for '<IMAGE>'\nmore" }), "awww: error: invalid value 'x' for '<IMAGE>'");
});

test("contract: loading, unavailable, empty (says where), ok with one action per image", () => {
  assert.equal(derive(null).state, "loading");
  const u = derive({ status: "unavailable", error: "awww-daemon is not running", dir: "/w" });
  assert.equal(u.state, "unavailable");
  assert.equal(u.detail.error, "awww-daemon is not running");
  assert.deepEqual(u.actions.map((a) => [a.id, a.enabled, a.role]), [["retry", true, "primary"]]);
  const e = derive({ status: "ready", dir: "/w", images: [] });
  assert.deepEqual([e.state, e.label, e.detail.dir, e.actions.length], ["empty", "no wallpapers", "/w", 0]);
  const c = derive({ status: "ready", dir: "/w", images: ["a.png", "b.jpg", "c.png"], current: "b.jpg" });
  assert.deepEqual([c.state, c.level, c.label, c.detail.current, c.detail.currentPath], ["ok", "normal", "b", "b.jpg", "/w/b.jpg"]);
  assert.deepEqual(c.actions.map((a) => [a.label, a.enabled, a.role ?? "", a.reason]), [["a", true, "", ""], ["b", false, "", "current"], ["c", true, "primary", ""]]);
  assert.deepEqual(c.detail.images[1], { name: "b.jpg", title: "b", path: "/w/b.jpg", current: true });
});

test("contract: the default is the first by name; the primary wraps; a failed switch is a notice", () => {
  const c = derive({ status: "ready", dir: "/w/", images: ["a.png", "b.png"], current: "" });
  assert.equal(c.detail.current, "a.png");
  assert.equal(c.detail.currentPath, "/w/a.png");
  const last = derive({ status: "ready", dir: "/w", images: ["a.png", "b.png"], current: "b.png", lastError: "awww: bad image" });
  assert.equal(last.actions.find((a) => a.role === "primary").arg.name, "a.png");
  assert.equal(last.level, "notice");
  assert.equal(derive({ status: "ready", dir: "/w", images: ["only.png"], current: "only.png" }).actions.some((a) => a.role === "primary"), false);
});

test("contract: invoke checks the image name against the list", () => {
  const c = derive({ status: "ready", dir: "/w", images: ["a.png", "b.png"], current: "a.png" });
  assert.equal(validate("wallpaper", c, "setWallpaper", { name: "b.png" }), "");
  assert.match(validate("wallpaper", c, "setWallpaper", { name: "a.png" }), /disabled: current/);
  assert.match(validate("wallpaper", c, "setWallpaper", { name: "../etc/x.png" }), /does not take/);
  assert.equal(stem("x.tar.gz"), "x.tar");
});
