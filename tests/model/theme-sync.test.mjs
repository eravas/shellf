import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdtempSync, mkdirSync, writeFileSync, readFileSync, readlinkSync,
  lstatSync, statSync, cpSync, chmodSync, rmSync, existsSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { all as genAll } from "../../scripts/gen-themes.mjs";
import { serializeBundle } from "../../model/externalThemes.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
const SYNC_SH = join(ROOT, "model/lib/sync-theme.sh");
const SYNC_LOCK_BG_SH = join(ROOT, "model/lib/sync-lock-bg.sh");
const LOCK_SH = join(ROOT, "session/config/swaylock/.config/swaylock/lock.sh");

function hasBin(name) {
  return spawnSync("sh", ["-c", `command -v "${name}" >/dev/null 2>&1`]).status === 0;
}

test("gen-themes: generates valid qt6ct, qss, swaylock, swaync, and fuzzel light/dark configs without GermaniaOne", () => {
  const files = genAll();
  assert.equal(files.size, 13);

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
    assert.match(sl, /^indicator-idle-visible$/m);
    assert.match(sl, /^indicator-radius=96$/m);
    assert.match(sl, /^scaling=fill$/m);
    assert.match(sl, /^color=[0-9a-f]{6,8}$/m);
    assert.match(sl, /^ring-color=[0-9a-f]{6,8}$/m);
    assert.doesNotMatch(sl, /GermaniaOne|Germania One/i);
    assert.doesNotMatch(sl, /#[0-9a-f]/i);

    const nc = files.get(`swaync/.config/swaync/colors-${scheme}.css`);
    assert.ok(nc, `missing swaync ${scheme}`);
    for (const sym of ["bg", "panel", "panel_ink", "panel_item", "accent", "warning", "critical", "focus", "edge_line"]) {
      assert.match(nc, new RegExp(`^@define-color ${sym} #[0-9A-F]{6,8};$`, "m"));
    }
    assert.match(nc, /--notification-icon-size: 32px;/);
    assert.match(nc, /IBM Plex Sans Condensed/);
    assert.match(nc, /IBM Plex Mono/);
    assert.doesNotMatch(nc, /GermaniaOne|Germania One/i);

    const fz = files.get(`fuzzel/.config/fuzzel/fuzzel-${scheme}.ini`);
    assert.ok(fz, `missing fuzzel ${scheme}`);
    assert.match(fz, /^font=IBM Plex Sans Condensed:size=12$/m);
    assert.match(fz, /^radius=0$/m);
    assert.match(fz, /^background=[0-9a-f]{8}$/m);
    assert.match(fz, /^selection=[0-9a-f]{8}$/m);
    assert.doesNotMatch(fz, /GermaniaOne|Germania One/i);

    if (hasBin("fuzzel")) {
      const r = spawnSync("fuzzel", ["--check-config", `--config=${join(ROOT, "session/config/fuzzel/.config/fuzzel", `fuzzel-${scheme}.ini`)}`], { encoding: "utf8" });
      assert.equal(r.status, 0, `fuzzel --check-config failed for ${scheme}: ${r.stderr}`);
    }
  }

  const qtConf = files.get("qt6ct/.config/qt6ct/qt6ct.conf");
  assert.match(qtConf, /^icon_theme=Adwaita$/m);
  assert.match(qtConf, /^color_scheme_path=.*shellf-light\.conf$/m);
  assert.match(qtConf, /^stylesheets=~\/\.config\/qt6ct\/qss\/shellf\.qss$/m);
  assert.doesNotMatch(qtConf, /GermaniaOne|Germania One/i);

  const qss = files.get("qt6ct/.config/qt6ct/qss/shellf.qss");
  assert.ok(qss);
  assert.match(qss, /border-radius: 0px;/);
  assert.match(qss, /border: 2px solid #FF5A1F;/);
  assert.doesNotMatch(qss, /GermaniaOne|Germania One/i);
});

test("swaync: config.json matches brut placement/timeouts and style.css parses cleanly in GTK4", () => {
  const cfgPath = join(ROOT, "session/config/swaync/.config/swaync/config.json");
  const cfg = JSON.parse(readFileSync(cfgPath, "utf8"));
  assert.equal(cfg.positionX, "left");
  assert.equal(cfg.positionY, "top");
  assert.equal(cfg["fit-to-screen"], false);
  assert.equal(cfg["control-center-layer"], "overlay");
  assert.equal(cfg["control-center-exclusive-zone"], false);
  assert.equal(cfg["control-center-width"], 268);
  assert.equal(cfg["control-center-height"], 400);
  assert.equal(cfg["notification-window-width"], 356);
  assert.equal(cfg.timeout, 5);
  assert.equal(cfg["timeout-low"], 5);
  assert.equal(cfg["timeout-critical"], 0);
  assert.equal(cfg["notification-grouping"], false);
  assert.equal("notification-icon-size" in cfg, false);

  if (hasBin("python3")) {
    const checkPy = spawnSync("python3", [
      "-c",
      [
        "import gi, pathlib, sys",
        "try:",
        "    gi.require_version('Gtk', '4.0')",
        "    from gi.repository import Gtk",
        "except Exception:",
        "    sys.exit(0)",
        "style = pathlib.Path(sys.argv[1]).read_text()",
        "style_body = '\\n'.join(l for l in style.splitlines() if not l.startswith('@import'))",
        "for s in ('light', 'dark'):",
        "    colors = pathlib.Path(sys.argv[2], f'colors-{s}.css').read_text()",
        "    p = Gtk.CssProvider()",
        "    errs = []",
        "    p.connect('parsing-error', lambda prov, sec, err: errs.append(f'{sec.get_start_location().lines+1}: {err.message}'))",
        "    p.load_from_data((colors + '\\n' + style_body).encode())",
        "    assert not errs, f'{s}: {errs}'",
      ].join("\n"),
      join(ROOT, "session/config/swaync/.config/swaync/style.css"),
      join(ROOT, "session/config/swaync/.config/swaync"),
    ], { encoding: "utf8" });
    assert.equal(checkPy.status, 0, checkPy.stderr);
  }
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
    for (const tool of ["qt6ct", "swaylock", "swaync", "fuzzel"]) {
      cpSync(join(ROOT, "session/config", tool, ".config", tool), join(repoCopy, tool), { recursive: true });
    }
    const qtBaseline = readFileSync(join(repoCopy, "qt6ct/qt6ct.conf"), "utf8");

    // Simulate stow symlinks in homeCfg.
    mkdirSync(join(homeCfg, "qt6ct/colors"), { recursive: true });
    mkdirSync(join(homeCfg, "qt6ct/qss"), { recursive: true });
    mkdirSync(join(homeCfg, "swaylock"), { recursive: true });
    mkdirSync(join(homeCfg, "swaync"), { recursive: true });
    mkdirSync(join(homeCfg, "fuzzel"), { recursive: true });
    const symlinkAll = (srcDir, dstDir) => {
      spawnSync("sh", ["-c", `for f in "$1"/*; do [ -f "$f" ] && ln -s "$f" "$2/$(basename "$f")"; done`, "sh", srcDir, dstDir]);
    };
    symlinkAll(join(repoCopy, "qt6ct"), join(homeCfg, "qt6ct"));
    symlinkAll(join(repoCopy, "qt6ct/colors"), join(homeCfg, "qt6ct/colors"));
    symlinkAll(join(repoCopy, "qt6ct/qss"), join(homeCfg, "qt6ct/qss"));
    symlinkAll(join(repoCopy, "swaylock"), join(homeCfg, "swaylock"));
    symlinkAll(join(repoCopy, "swaync"), join(homeCfg, "swaync"));
    symlinkAll(join(repoCopy, "fuzzel"), join(homeCfg, "fuzzel"));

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
    assert.equal(readlinkSync(join(homeCfg, "fuzzel/fuzzel.ini")), "fuzzel-dark.ini");
    assert.equal(readFileSync(ncLog, "utf8").trim(), "-rs");

    // Light switch
    r = run("light");
    assert.equal(r.status, 0, r.stderr);
    assert.match(readFileSync(join(homeCfg, "qt6ct/qt6ct.conf"), "utf8"), new RegExp(`^color_scheme_path=${homeCfg}/qt6ct/colors/shellf-light\\.conf$`, "m"));
    assert.equal(readlinkSync(join(homeCfg, "swaylock/config")), "config-light");
    assert.equal(readlinkSync(join(homeCfg, "swaync/colors.css")), "colors-light.css");
    assert.equal(readlinkSync(join(homeCfg, "fuzzel/fuzzel.ini")), "fuzzel-light.ini");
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

test("externalThemes & sync-theme.sh --regen: preserves symlinks when unchanged, regenerates from modified tokens, and keeps user/standalone files safe", () => {
  const tokens = JSON.parse(readFileSync(join(ROOT, "skins/brut/tokens.json"), "utf8"));
  const sameRes = serializeBundle(tokens);
  assert.equal(sameRes.ok, true);
  assert.equal((sameRes.bundle.match(/<<<SHELLF_FILE /g) || []).length, 10);
  assert.equal(serializeBundle({ version: 99 }).ok, false);

  const dir = mkdtempSync(join(tmpdir(), "shellf-themeregen-"));
  try {
    const repoCopy = join(dir, "repo-cfg");
    const homeCfg = join(dir, "xdg-cfg");
    const bin = join(dir, "bin");
    mkdirSync(repoCopy, { recursive: true });
    mkdirSync(homeCfg, { recursive: true });
    mkdirSync(bin, { recursive: true });

    for (const tool of ["qt6ct", "swaylock", "swaync", "fuzzel"]) {
      cpSync(join(ROOT, "session/config", tool, ".config", tool), join(repoCopy, tool), { recursive: true });
    }
    mkdirSync(join(homeCfg, "qt6ct/colors"), { recursive: true });
    mkdirSync(join(homeCfg, "qt6ct/qss"), { recursive: true });
    mkdirSync(join(homeCfg, "swaylock"), { recursive: true });
    mkdirSync(join(homeCfg, "swaync"), { recursive: true });
    mkdirSync(join(homeCfg, "fuzzel"), { recursive: true });
    const symlinkAll = (srcDir, dstDir) => {
      spawnSync("sh", ["-c", `for f in "$1"/*; do [ -f "$f" ] && ln -s "$f" "$2/$(basename "$f")"; done`, "sh", srcDir, dstDir]);
    };
    symlinkAll(join(repoCopy, "qt6ct"), join(homeCfg, "qt6ct"));
    symlinkAll(join(repoCopy, "qt6ct/colors"), join(homeCfg, "qt6ct/colors"));
    symlinkAll(join(repoCopy, "qt6ct/qss"), join(homeCfg, "qt6ct/qss"));
    symlinkAll(join(repoCopy, "swaylock"), join(homeCfg, "swaylock"));
    symlinkAll(join(repoCopy, "swaync"), join(homeCfg, "swaync"));
    symlinkAll(join(repoCopy, "fuzzel"), join(homeCfg, "fuzzel"));

    const ncLog = join(dir, "swaync-client.log");
    writeFileSync(join(bin, "swaync-client"), `#!/bin/sh\necho "$*" >> "${ncLog}"\n`);
    chmodSync(join(bin, "swaync-client"), 0o755);

    const runRegen = (scheme, bundle, cfgDir = homeCfg) => spawnSync("sh", [SYNC_SH, scheme, "--regen"], {
      env: Object.assign({}, process.env, {
        XDG_CONFIG_HOME: cfgDir,
        PATH: `${bin}:${process.env.PATH}`,
        SHELLF_THEME_RELOAD_SWAYNC: "1",
      }),
      input: bundle,
      encoding: "utf8",
    });

    // Unchanged tokens: symlinks to stow remain intact.
    let r = runRegen("light", sameRes.bundle);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(lstatSync(join(homeCfg, "swaync/colors-light.css")).isSymbolicLink(), true);
    assert.equal(lstatSync(join(homeCfg, "swaylock/config-light")).isSymbolicLink(), true);
    assert.equal(lstatSync(join(homeCfg, "fuzzel/fuzzel-light.ini")).isSymbolicLink(), true);

    // Modified notice color: replaces target files atomically without mutating repoCopy, and keeps custom qt6ct/qss untouched if unmanaged.
    const edited = JSON.parse(JSON.stringify(tokens));
    edited.schemes.light.color.notice = "#00AA88";
    edited.schemes.dark.color.notice = "#00AA88";
    const modRes = serializeBundle(edited);
    assert.equal(modRes.ok, true);

    // Custom user file without generator header stays untouched.
    writeFileSync(join(homeCfg, "fuzzel/fuzzel-light.ini"), "[main]\n# user custom fuzzel\n");

    const repoSwayncBefore = readFileSync(join(repoCopy, "swaync/colors-dark.css"), "utf8");
    r = runRegen("dark", modRes.bundle);
    assert.equal(r.status, 0, r.stderr);

    assert.equal(lstatSync(join(homeCfg, "swaync/colors-dark.css")).isSymbolicLink(), false);
    assert.match(readFileSync(join(homeCfg, "swaync/colors-dark.css"), "utf8"), /@define-color accent #00AA88;/);
    assert.match(readFileSync(join(homeCfg, "swaylock/config-dark"), "utf8"), /^key-hl-color=00aa88$/m);
    assert.match(readFileSync(join(homeCfg, "fuzzel/fuzzel-dark.ini"), "utf8"), /^selection=00aa88ff$/m);
    assert.match(readFileSync(join(homeCfg, "qt6ct/qt6ct.conf"), "utf8"), new RegExp(`^color_scheme_path=${homeCfg}/qt6ct/colors/shellf-dark\\.conf$`, "m"));
    assert.match(readFileSync(join(homeCfg, "fuzzel/fuzzel-light.ini"), "utf8"), /user custom fuzzel/);
    assert.equal(readFileSync(join(repoCopy, "swaync/colors-dark.css"), "utf8"), repoSwayncBefore);
    assert.equal(readlinkSync(join(homeCfg, "swaync/colors.css")), "colors-dark.css");
    assert.equal(readFileSync(ncLog, "utf8").trim().split("\n").length, 2);

    // Empty XDG_CONFIG_HOME (standalone install): creates nothing, exits 0.
    const emptyCfg = join(dir, "empty-regen");
    mkdirSync(emptyCfg);
    r = runRegen("dark", modRes.bundle, emptyCfg);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(existsSync(join(emptyCfg, "swaync")), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("sync-lock-bg.sh & lock.sh: blur-cache lifecycle, no-op without ffmpeg, and swaylock arg selection", () => {
  const dir = mkdtempSync(join(tmpdir(), "shellf-lockbg-"));
  try {
    const cache = join(dir, "cache");
    const minBin = join(dir, "minbin");
    mkdirSync(minBin, { recursive: true });
    for (const t of ["sh", "cat", "mkdir", "mktemp", "mv", "rm", "stat"]) {
      const p = spawnSync("sh", ["-c", `command -v "${t}"`], { encoding: "utf8" }).stdout.trim();
      if (p) cpSync(p, join(minBin, t));
    }

    // Missing source image -> exit 0, no cache created.
    let r = spawnSync("sh", [SYNC_LOCK_BG_SH, join(dir, "nope.png")], {
      env: { PATH: minBin, XDG_CACHE_HOME: cache, HOME: dir },
      encoding: "utf8",
    });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(existsSync(join(cache, "shellf/lock-wallpaper.png")), false);

    // Clear when already empty -> exit 0.
    r = spawnSync("sh", [SYNC_LOCK_BG_SH, "--clear"], {
      env: { PATH: minBin, XDG_CACHE_HOME: cache, HOME: dir },
      encoding: "utf8",
    });
    assert.equal(r.status, 0, r.stderr);

    if (hasBin("ffmpeg")) {
      const srcImg = join(dir, "wall.png");
      const gen = spawnSync("ffmpeg", ["-nostdin", "-v", "error", "-y", "-f", "lavfi", "-i", "color=c=#224466:s=320x200", "-frames:v", "1", srcImg], { encoding: "utf8" });
      assert.equal(gen.status, 0, gen.stderr);

      // Missing ffmpeg on PATH -> graceful exit 0, no cache created.
      r = spawnSync("sh", [SYNC_LOCK_BG_SH, srcImg], {
        env: { PATH: minBin, XDG_CACHE_HOME: cache, HOME: dir },
        encoding: "utf8",
      });
      assert.equal(r.status, 0, r.stderr);
      assert.equal(existsSync(join(cache, "shellf/lock-wallpaper.png")), false);

      // With ffmpeg -> renders cached PNG and stamp.
      r = spawnSync("sh", [SYNC_LOCK_BG_SH, srcImg], {
        env: { PATH: process.env.PATH, XDG_CACHE_HOME: cache, HOME: dir },
        encoding: "utf8",
      });
      assert.equal(r.status, 0, r.stderr);
      const outPng = join(cache, "shellf/lock-wallpaper.png");
      assert.equal(existsSync(outPng), true);
      const firstMtime = statSync(outPng).mtimeMs;

      // Second run with unchanged image is a cache hit (mtime unchanged).
      r = spawnSync("sh", [SYNC_LOCK_BG_SH, srcImg], {
        env: { PATH: process.env.PATH, XDG_CACHE_HOME: cache, HOME: dir },
        encoding: "utf8",
      });
      assert.equal(r.status, 0, r.stderr);
      assert.equal(statSync(outPng).mtimeMs, firstMtime);

      // Test lock.sh with cached wallpaper vs after --clear vs while swaylock is running.
      const lockBin = join(dir, "lockbin");
      const lockLog = join(dir, "swaylock.log");
      mkdirSync(lockBin, { recursive: true });
      writeFileSync(join(lockBin, "swaylock"), `#!/bin/sh\necho "$*" >> "${lockLog}"\n`);
      writeFileSync(join(lockBin, "pgrep"), "#!/bin/sh\nexit 1\n");
      chmodSync(join(lockBin, "swaylock"), 0o755);
      chmodSync(join(lockBin, "pgrep"), 0o755);

      r = spawnSync("sh", [LOCK_SH], {
        env: { PATH: `${lockBin}:${process.env.PATH}`, XDG_CACHE_HOME: cache, HOME: dir },
        encoding: "utf8",
      });
      assert.equal(r.status, 0, r.stderr);
      assert.equal(readFileSync(lockLog, "utf8").trim(), `--daemonize -i ${outPng} -s fill`);

      // --clear deletes cache, and lock.sh falls back to --daemonize.
      r = spawnSync("sh", [SYNC_LOCK_BG_SH, "--clear"], {
        env: { PATH: process.env.PATH, XDG_CACHE_HOME: cache, HOME: dir },
        encoding: "utf8",
      });
      assert.equal(r.status, 0, r.stderr);
      assert.equal(existsSync(outPng), false);

      writeFileSync(lockLog, "");
      r = spawnSync("sh", [LOCK_SH], {
        env: { PATH: `${lockBin}:${process.env.PATH}`, XDG_CACHE_HOME: cache, HOME: dir },
        encoding: "utf8",
      });
      assert.equal(r.status, 0, r.stderr);
      assert.equal(readFileSync(lockLog, "utf8").trim(), "--daemonize");

      // When pgrep reports swaylock running, lock.sh exits 0 without invoking swaylock.
      writeFileSync(join(lockBin, "pgrep"), "#!/bin/sh\nexit 0\n");
      writeFileSync(lockLog, "");
      r = spawnSync("sh", [LOCK_SH], {
        env: { PATH: `${lockBin}:${process.env.PATH}`, XDG_CACHE_HOME: cache, HOME: dir },
        encoding: "utf8",
      });
      assert.equal(r.status, 0, r.stderr);
      assert.equal(readFileSync(lockLog, "utf8"), "");
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("externalThemes & sync-theme.sh --regen: preserves symlinks when unchanged, regenerates from modified tokens, and keeps user/standalone files safe", () => {
  const tokens = JSON.parse(readFileSync(join(ROOT, "skins/brut/tokens.json"), "utf8"));
  const sameRes = serializeBundle(tokens);
  assert.equal(sameRes.ok, true);
  assert.equal((sameRes.bundle.match(/<<<SHELLF_FILE /g) || []).length, 10);
  assert.equal(serializeBundle({ version: 99 }).ok, false);

  const dir = mkdtempSync(join(tmpdir(), "shellf-themeregen-"));
  try {
    const repoCopy = join(dir, "repo-cfg");
    const homeCfg = join(dir, "xdg-cfg");
    const bin = join(dir, "bin");
    mkdirSync(repoCopy, { recursive: true });
    mkdirSync(homeCfg, { recursive: true });
    mkdirSync(bin, { recursive: true });

    for (const tool of ["qt6ct", "swaylock", "swaync", "fuzzel"]) {
      cpSync(join(ROOT, "session/config", tool, ".config", tool), join(repoCopy, tool), { recursive: true });
    }
    mkdirSync(join(homeCfg, "qt6ct/colors"), { recursive: true });
    mkdirSync(join(homeCfg, "qt6ct/qss"), { recursive: true });
    mkdirSync(join(homeCfg, "swaylock"), { recursive: true });
    mkdirSync(join(homeCfg, "swaync"), { recursive: true });
    mkdirSync(join(homeCfg, "fuzzel"), { recursive: true });
    const symlinkAll = (srcDir, dstDir) => {
      spawnSync("sh", ["-c", `for f in "$1"/*; do [ -f "$f" ] && ln -s "$f" "$2/$(basename "$f")"; done`, "sh", srcDir, dstDir]);
    };
    symlinkAll(join(repoCopy, "qt6ct"), join(homeCfg, "qt6ct"));
    symlinkAll(join(repoCopy, "qt6ct/colors"), join(homeCfg, "qt6ct/colors"));
    symlinkAll(join(repoCopy, "qt6ct/qss"), join(homeCfg, "qt6ct/qss"));
    symlinkAll(join(repoCopy, "swaylock"), join(homeCfg, "swaylock"));
    symlinkAll(join(repoCopy, "swaync"), join(homeCfg, "swaync"));
    symlinkAll(join(repoCopy, "fuzzel"), join(homeCfg, "fuzzel"));

    const ncLog = join(dir, "swaync-client.log");
    writeFileSync(join(bin, "swaync-client"), `#!/bin/sh\necho "$*" >> "${ncLog}"\n`);
    chmodSync(join(bin, "swaync-client"), 0o755);

    const runRegen = (scheme, bundle, cfgDir = homeCfg) => spawnSync("sh", [SYNC_SH, scheme, "--regen"], {
      env: Object.assign({}, process.env, {
        XDG_CONFIG_HOME: cfgDir,
        PATH: `${bin}:${process.env.PATH}`,
        SHELLF_THEME_RELOAD_SWAYNC: "1",
      }),
      input: bundle,
      encoding: "utf8",
    });

    // Unchanged tokens: symlinks to stow remain intact.
    let r = runRegen("light", sameRes.bundle);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(lstatSync(join(homeCfg, "swaync/colors-light.css")).isSymbolicLink(), true);
    assert.equal(lstatSync(join(homeCfg, "swaylock/config-light")).isSymbolicLink(), true);
    assert.equal(lstatSync(join(homeCfg, "fuzzel/fuzzel-light.ini")).isSymbolicLink(), true);

    // Modified notice color: replaces target files atomically without mutating repoCopy, and keeps custom qt6ct/qss untouched if unmanaged.
    const edited = JSON.parse(JSON.stringify(tokens));
    edited.schemes.light.color.notice = "#00AA88";
    edited.schemes.dark.color.notice = "#00AA88";
    const modRes = serializeBundle(edited);
    assert.equal(modRes.ok, true);

    // Custom user file without generator header stays untouched.
    writeFileSync(join(homeCfg, "fuzzel/fuzzel-light.ini"), "[main]\n# user custom fuzzel\n");

    const repoSwayncBefore = readFileSync(join(repoCopy, "swaync/colors-dark.css"), "utf8");
    r = runRegen("dark", modRes.bundle);
    assert.equal(r.status, 0, r.stderr);

    assert.equal(lstatSync(join(homeCfg, "swaync/colors-dark.css")).isSymbolicLink(), false);
    assert.match(readFileSync(join(homeCfg, "swaync/colors-dark.css"), "utf8"), /@define-color accent #00AA88;/);
    assert.match(readFileSync(join(homeCfg, "swaylock/config-dark"), "utf8"), /^key-hl-color=00aa88$/m);
    assert.match(readFileSync(join(homeCfg, "fuzzel/fuzzel-dark.ini"), "utf8"), /^selection=00aa88ff$/m);
    assert.match(readFileSync(join(homeCfg, "qt6ct/qt6ct.conf"), "utf8"), new RegExp(`^color_scheme_path=${homeCfg}/qt6ct/colors/shellf-dark\\.conf$`, "m"));
    assert.match(readFileSync(join(homeCfg, "fuzzel/fuzzel-light.ini"), "utf8"), /user custom fuzzel/);
    assert.equal(readFileSync(join(repoCopy, "swaync/colors-dark.css"), "utf8"), repoSwayncBefore);
    assert.equal(readlinkSync(join(homeCfg, "swaync/colors.css")), "colors-dark.css");
    assert.equal(readFileSync(ncLog, "utf8").trim().split("\n").length, 2);

    // Empty XDG_CONFIG_HOME (standalone install): creates nothing, exits 0.
    const emptyCfg = join(dir, "empty-regen");
    mkdirSync(emptyCfg);
    r = runRegen("dark", modRes.bundle, emptyCfg);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(existsSync(join(emptyCfg, "swaync")), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("parseThemeState and themeStateText round-trip persisted light/dark choice", async () => {
  const { parseThemeState, themeStateText } = await import("../../model/externalThemes.mjs");
  assert.equal(parseThemeState(themeStateText("dark")), "dark");
  assert.equal(parseThemeState(themeStateText("light")), "light");
  assert.equal(parseThemeState('{"scheme":"other"}'), "");
  assert.equal(parseThemeState("not json"), "");
});

test("serializeBundle accepts minimal skin-agnostic external-theme.json with zero brut keys", async () => {
  const { serializeBundle } = await import("../../model/externalThemes.mjs");
  const minimal = {
    version: 1,
    font: { ui: "Inter", mono: "JetBrains Mono" },
    schemes: {
      light: {
        bg: "#f5f5f5", surface: "#ffffff", fg: "#111111", fgMuted: "#666666",
        border: "#cccccc", accent: "#0055ff", accentFg: "#ffffff",
        warning: "#cc8800", critical: "#cc0022", shadow: "#33000000",
      },
      dark: {
        bg: "#121212", surface: "#1e1e1e", fg: "#eeeeee", fgMuted: "#999999",
        border: "#333333", accent: "#4488ff", accentFg: "#000000",
        warning: "#eeaa22", critical: "#ff4455", shadow: "#88000000",
      },
    },
  };
  const res = serializeBundle(minimal);
  assert.equal(res.ok, true, res.error);
  assert.match(res.bundle, /<<<SHELLF_FILE qt6ct\/qt6ct\.conf>>>/);
  assert.match(res.bundle, /font=Inter:size=12/);
  assert.match(res.bundle, /@define-color accent #0055FF;/);
  assert.match(res.bundle, /@define-color accent #4488FF;/);
});
