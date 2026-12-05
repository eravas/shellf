import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readlinkSync, lstatSync, cpSync, chmodSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { all as genAll } from "../../scripts/gen-themes.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
const SYNC_SH = join(ROOT, "model/lib/sync-theme.sh");

test("gen-themes: generates valid qt6ct, swaylock, and swaync light/dark configs without GermaniaOne", () => {
  const files = genAll();
  assert.equal(files.size, 9);

  for (const scheme of ["light", "dark"]) {
    const qt = files.get(`qt6ct/.config/qt6ct/colors/shellf-${scheme}.conf`);
    assert.ok(qt, `missing qt6ct ${scheme}`);
    for (const key of ["active_colors", "disabled_colors", "inactive_colors"]) {
      const m = qt.match(new RegExp(`^${key}=(.+)$`, "m"));
      assert.ok(m, `missing ${key} in qt6ct ${scheme}`);
      const cols = m[1].split(",").map((s) => s.trim());
      assert.equal(cols.length, 22, `${key} should have 22 Qt 6 QPalette roles`);
      for (const c of cols) assert.match(c, /^#[0-9a-f]{8}$/i);
    }

    const sl = files.get(`swaylock/.config/swaylock/config-${scheme}`);
    assert.ok(sl, `missing swaylock ${scheme}`);
    assert.match(sl, /^font=IBM Plex Sans Condensed$/m);
    assert.match(sl, /^color=[0-9a-f]{6,8}$/m);
    assert.match(sl, /^ring-color=[0-9a-f]{6,8}$/m);
    assert.doesNotMatch(sl, /GermaniaOne|Germania One/i);
    assert.doesNotMatch(sl, /#[0-9a-f]/i);

    const nc = files.get(`swaync/.config/swaync/colors-${scheme}.css`);
    assert.ok(nc, `missing swaync ${scheme}`);
    assert.match(nc, /^@define-color bg #[0-9A-F]{6,8};$/m);
    assert.match(nc, /^@define-color accent #[0-9A-F]{6,8};$/m);
    assert.match(nc, /^@define-color critical #[0-9A-F]{6,8};$/m);
    assert.match(nc, /IBM Plex Sans Condensed/);
    assert.match(nc, /IBM Plex Mono/);
    assert.doesNotMatch(nc, /GermaniaOne|Germania One/i);
  }

  const qtConf = files.get("qt6ct/.config/qt6ct/qt6ct.conf");
  assert.match(qtConf, /^icon_theme=Adwaita$/m);
  assert.match(qtConf, /^color_scheme_path=.*shellf-light\.conf$/m);
  assert.doesNotMatch(qtConf, /GermaniaOne|Germania One/i);
});

test("sync-theme.sh: switches dark/light without mutating stow targets, reloads stubbed swaync-client, and no-ops when absent", () => {
  const dir = mkdtempSync(join(tmpdir(), "shellf-themesync-"));
  try {
    const repoCopy = join(dir, "repo-cfg");
    const homeCfg = join(dir, "xdg-cfg");
    const bin = join(dir, "bin");
    mkdirSync(repoCopy, { recursive: true });
    mkdirSync(homeCfg, { recursive: true });
    mkdirSync(bin, { recursive: true });

    // Copy generated configs into a simulated stow source so we verify targets stay untouched.
    for (const tool of ["qt6ct", "swaylock", "swaync"]) {
      cpSync(join(ROOT, "session/config", tool, ".config", tool), join(repoCopy, tool), { recursive: true });
    }
    const qtBaseline = readFileSync(join(repoCopy, "qt6ct/qt6ct.conf"), "utf8");

    // Simulate stow symlinks in homeCfg.
    mkdirSync(join(homeCfg, "qt6ct/colors"), { recursive: true });
    mkdirSync(join(homeCfg, "swaylock"), { recursive: true });
    mkdirSync(join(homeCfg, "swaync"), { recursive: true });
    const symlinkAll = (srcDir, dstDir) => {
      spawnSync("sh", ["-c", `for f in "$1"/*; do [ -f "$f" ] && ln -s "$f" "$2/$(basename "$f")"; done`, "sh", srcDir, dstDir]);
    };
    symlinkAll(join(repoCopy, "qt6ct"), join(homeCfg, "qt6ct"));
    symlinkAll(join(repoCopy, "qt6ct/colors"), join(homeCfg, "qt6ct/colors"));
    symlinkAll(join(repoCopy, "swaylock"), join(homeCfg, "swaylock"));
    symlinkAll(join(repoCopy, "swaync"), join(homeCfg, "swaync"));

    // Stub swaync-client to record invocations.
    const ncLog = join(dir, "swaync-client.log");
    writeFileSync(join(bin, "swaync-client"), `#!/bin/sh\necho "$*" >> "${ncLog}"\n`);
    chmodSync(join(bin, "swaync-client"), 0o755);

    const run = (arg, extraEnv = {}) => spawnSync("sh", [SYNC_SH, arg], {
      env: Object.assign({}, process.env, {
        XDG_CONFIG_HOME: homeCfg,
        PATH: `${bin}:${process.env.PATH}`,
        SHELLF_THEME_RELOAD_SWAYNC: "1",
      }, extraEnv),
      encoding: "utf8",
    });

    // Dark switch
    let r = run("dark");
    assert.equal(r.status, 0, r.stderr);
    assert.equal(lstatSync(join(homeCfg, "qt6ct/qt6ct.conf")).isSymbolicLink(), false);
    assert.match(readFileSync(join(homeCfg, "qt6ct/qt6ct.conf"), "utf8"), new RegExp(`^color_scheme_path=${homeCfg}/qt6ct/colors/shellf-dark\\.conf$`, "m"));
    assert.equal(readFileSync(join(repoCopy, "qt6ct/qt6ct.conf"), "utf8"), qtBaseline);
    assert.equal(readlinkSync(join(homeCfg, "swaylock/config")), "config-dark");
    assert.equal(readlinkSync(join(homeCfg, "swaync/colors.css")), "colors-dark.css");
    assert.equal(readFileSync(ncLog, "utf8").trim(), "-rs");

    // Light switch
    r = run("light");
    assert.equal(r.status, 0, r.stderr);
    assert.match(readFileSync(join(homeCfg, "qt6ct/qt6ct.conf"), "utf8"), new RegExp(`^color_scheme_path=${homeCfg}/qt6ct/colors/shellf-light\\.conf$`, "m"));
    assert.equal(readlinkSync(join(homeCfg, "swaylock/config")), "config-light");
    assert.equal(readlinkSync(join(homeCfg, "swaync/colors.css")), "colors-light.css");
    assert.equal(readFileSync(ncLog, "utf8").trim().split("\n").length, 2);

    // Unrelated user qt6ct.conf is left untouched.
    writeFileSync(join(homeCfg, "qt6ct/qt6ct.conf"), "[Appearance]\ncolor_scheme_path=/tmp/custom.conf\n");
    r = run("dark");
    assert.equal(r.status, 0, r.stderr);
    assert.match(readFileSync(join(homeCfg, "qt6ct/qt6ct.conf"), "utf8"), /\/tmp\/custom\.conf/);

    // Empty XDG_CONFIG_HOME (standalone shellf install): graceful no-op, exit 0.
    const emptyCfg = join(dir, "empty-cfg");
    mkdirSync(emptyCfg);
    r = spawnSync("sh", [SYNC_SH, "dark"], {
      env: { PATH: process.env.PATH, XDG_CONFIG_HOME: emptyCfg },
      encoding: "utf8",
    });
    assert.equal(r.status, 0, r.stderr);

    // Invalid scheme exits non-zero.
    r = run("sepia");
    assert.notEqual(r.status, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
