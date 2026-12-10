import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdtempSync, mkdirSync, writeFileSync, readFileSync, readlinkSync,
  lstatSync, statSync, cpSync, chmodSync, rmSync, existsSync, unlinkSync, symlinkSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { all as genAll } from "../../scripts/gen-themes.mjs";
import { serializeBundle, managedThemeFiles } from "../../model/externalThemes.mjs";
import { stripComments } from "../../config/parse.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
const SYNC_SH = join(ROOT, "model/lib/sync-theme.sh");
const SYNC_LOCK_BG_SH = join(ROOT, "model/lib/sync-lock-bg.sh");
// The scripts also update the real login screen's cache; keep the tests out of it.
process.env.SHELLF_GREETER_DIR = join(tmpdir(), "shellf-test-no-greeter");
// Since the repo split the session configs (stow/<tool>/...) and install.sh live in the
// dotfiles repo. Tests that check shellf's generator and scripts against them find it as
// shellf's parent (shellf is its submodule) or through $SHELLF_DOTFILES; without it they
// are skipped, with the reason in the test output.
const DOTFILES = (() => {
  const cands = [process.env.SHELLF_DOTFILES, join(ROOT, "..")].filter(Boolean);
  for (const d of cands) if (existsSync(join(d, "stow")) && existsSync(join(d, "install.sh"))) return d;
  return null;
})();
const NEED_DOTFILES = DOTFILES ? {} : { skip: "dotfiles repo not found (shellf's parent or $SHELLF_DOTFILES)" };
const STOW = (...parts) => join(DOTFILES ?? "/nonexistent", "stow", ...parts);
const LOCK_SH = STOW("swaylock/.config/swaylock/lock.sh");
const hexRgb = (h) => h.replace(/^#/, "").toLowerCase();

function hasBin(name) {
  return spawnSync("sh", ["-c", `command -v "${name}" >/dev/null 2>&1`]).status === 0;
}

test("gen-themes: generates valid qt6ct, qss, swaylock, rofi, waybar, mango, and hypr light/dark configs without GermaniaOne", () => {
  const rawTokens = JSON.parse(readFileSync(join(ROOT, "presentation/ui/tokens.json"), "utf8"));
  const mtf = managedThemeFiles();
  const files = genAll();
  assert.equal(files.size, mtf.regenWhitelist.length + mtf.symlinkTargets.length);
  assert.equal(files.has("fuzzel/.config/fuzzel/fuzzel-light.ini"), false);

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
    assert.match(sl, /^font=.+$/m);
    assert.match(sl, /^indicator-idle-visible$/m);
    assert.match(sl, /^indicator-radius=\d+$/m);
    assert.match(sl, /^scaling=fill$/m);
    assert.match(sl, /^color=[0-9a-f]{6,8}$/m);
    assert.match(sl, /^ring-color=[0-9a-f]{6,8}$/m);
    assert.doesNotMatch(sl, /GermaniaOne|Germania One/i);
    assert.doesNotMatch(sl, /#[0-9a-f]/i);

    const rf = files.get(`rofi/.config/rofi/colors-${scheme}.rasi`);
    assert.ok(rf, `missing rofi ${scheme}`);
    assert.match(rf, /^\s*font:\s*"[^"]+";$/m);
    for (const v of ["ground", "surface", "recess", "well", "well-ink", "alt", "alt-ink", "ink", "ink-muted",
      "ink-ghost", "line", "frame", "accent", "accent-ink", "critical", "critical-ink", "ok", "magic", "info"]) {
      assert.match(rf, new RegExp(`^\\s*${v}:\\s*#[0-9A-F]{6,8};$`, "m"), `rofi ${scheme} lacks ${v}`);
    }
    assert.match(rf, new RegExp(`header-dots: url\\("dots-${scheme}\\.svg", none\\);`));
    assert.doesNotMatch(rf, /GermaniaOne|Germania One/i);

    const wb = files.get(`waybar/.config/waybar/colors-${scheme}.css`);
    assert.ok(wb, `missing waybar ${scheme}`);
    for (const sym of ["bar", "bar_border", "plate", "dock", "ink", "accent", "warning", "critical", "focus"]) {
      assert.match(wb, new RegExp(`^@define-color ${sym} #[0-9A-F]{6,8};$`, "m"));
    }
    assert.doesNotMatch(wb, /GermaniaOne|Germania One/i);

    const focusHex = hexRgb(rawTokens.schemes[scheme].color.accent);
    const mc = files.get(`mango/.config/mango/colors-${scheme}.conf`);
    assert.ok(mc, `missing mango ${scheme}`);
    assert.match(mc, new RegExp(`^focus_color=0x${focusHex}ff$`, "m"));

    const hl = files.get(`hypr/.config/hypr/colors-${scheme}.lua`);
    assert.ok(hl, `missing hypr ${scheme}`);
    assert.ok(hl.includes(`active_border = "rgba(${focusHex}ff)"`));

    const lk = files.get(`hypr/.config/hypr/hyprlock-colors-${scheme}.conf`);
    for (const role of ["ground", "surface", "frame", "ink", "accent", "critical"])
      assert.ok(lk.includes(`$${role} = rgba(${hexRgb(rawTokens.schemes[scheme].color[role])}ff)\n`), `hyprlock ${scheme} ${role}`);
  }

  if (DOTFILES && hasBin("rofi")) {
    const rc = spawnSync("rofi", ["-config", STOW("rofi/.config/rofi/config.rasi"), "-dump-config"], { encoding: "utf8" });
    assert.equal(rc.status, 0, `rofi -dump-config failed: ${rc.stderr}`);
    assert.doesNotMatch(rc.stderr, /WARNING|Error|Failed/i);
    const rt = spawnSync("rofi", ["-no-config", "-theme", STOW("rofi/.config/rofi/theme.rasi"), "-dump-theme"], { encoding: "utf8" });
    assert.equal(rt.status, 0, `rofi -dump-theme failed: ${rt.stderr}`);
    assert.doesNotMatch(rt.stderr, /WARNING|Error|Failed/i);
  }

  const qtConf = files.get("qt6ct/.config/qt6ct/qt6ct.conf");
  assert.match(qtConf, /^icon_theme=\S+$/m);
  assert.match(qtConf, /^color_scheme_path=.*shellf-light\.conf$/m);
  assert.match(qtConf, /^stylesheets=~\/\.config\/qt6ct\/qss\/shellf\.qss$/m);
  assert.doesNotMatch(qtConf, /GermaniaOne|Germania One/i);

  const qss = files.get("qt6ct/.config/qt6ct/qss/shellf.qss");
  assert.ok(qss);
  assert.match(qss, /border: 2px solid palette\(accent\);/);
  assert.doesNotMatch(qss, /GermaniaOne|Germania One/i);

  const qtLight = files.get("qt6ct/.config/qt6ct/colors/shellf-light.conf");
  const lightCols = qtLight.match(/^active_colors=(.+)$/m)[1].split(",").map((s) => s.trim());
  assert.equal(lightCols[21].toLowerCase(), `#ff${hexRgb(rawTokens.schemes.light.color.accent)}`);
  // alt is reserved for chosen UI: no Qt palette slot takes it (selection is accent, links info).
  for (const [i, role] of [[12, "accent"], [13, "accentInk"], [14, "info"]])
    assert.equal(lightCols[i].toLowerCase(), `#ff${hexRgb(rawTokens.schemes.light.color[role])}`);
  assert.ok(!lightCols.some((c) => c.toLowerCase() === `#ff${hexRgb(rawTokens.schemes.light.color.alt)}`));
});

test("waybar: config.jsonc is valid JSONC with expected modules/handoffs and style.css parses cleanly in GTK3", NEED_DOTFILES, () => {
  const cfgText = readFileSync(STOW("waybar/.config/waybar/config.jsonc"), "utf8");
  const cfg = JSON.parse(stripComments(cfgText));
  assert.ok(["left", "right"].includes(cfg.position));
  assert.ok(Array.isArray(cfg["modules-left"]) && cfg["modules-left"].length > 0);
  assert.ok(Array.isArray(cfg["modules-right"]) && cfg["modules-right"].length > 0);
  assert.match(cfg["custom/power"]["on-click"], /power-menu\.sh/);

  if (hasBin("python3")) {
    const checkPy = spawnSync("python3", [
      "-c",
      [
        "import gi, os, pathlib, shutil, sys, tempfile",
        "try:",
        "    gi.require_version('Gtk', '3.0')",
        "    from gi.repository import Gtk",
        "except Exception:",
        "    sys.exit(0)",
        "src = pathlib.Path(sys.argv[1])",
        "with tempfile.TemporaryDirectory() as td:",
        "    tdp = pathlib.Path(td)",
        "    shutil.copy(src / 'style.css', tdp / 'style.css')",
        "    shutil.copy(src / 'colors-light.css', tdp / 'colors-light.css')",
        "    shutil.copy(src / 'colors-dark.css', tdp / 'colors-dark.css')",
        "    for s in ('light', 'dark'):",
        "        c = tdp / 'colors.css'",
        "        if c.exists() or c.is_symlink(): c.unlink()",
        "        os.symlink(f'colors-{s}.css', c)",
        "        p = Gtk.CssProvider()",
        "        errs = []",
        "        p.connect('parsing-error', lambda prov, sec, err: errs.append(f'{sec.get_start_location().lines+1}: {err.message}'))",
        "        p.load_from_path(str(tdp / 'style.css'))",
        "        assert not errs, f'{s}: {errs}'",
      ].join("\n"),
      STOW("waybar/.config/waybar"),
    ], { encoding: "utf8" });
    assert.equal(checkPy.status, 0, checkPy.stderr);
  }
});

test("sync-theme.sh: switches dark/light without mutating stow targets, leaves custom files safe, and no-ops when absent", NEED_DOTFILES, () => {
  const dir = mkdtempSync(join(tmpdir(), "shellf-themesync-"));
  try {
    const repoCopy = join(dir, "repo-cfg");
    const homeCfg = join(dir, "xdg-cfg");
    mkdirSync(repoCopy, { recursive: true });
    mkdirSync(homeCfg, { recursive: true });

    // Copy generated configs into a simulated stow source so we verify targets stay untouched.
    for (const tool of ["qt6ct", "swaylock", "rofi", "waybar", "mango", "hypr"]) {
      cpSync(STOW(tool, ".config", tool), join(repoCopy, tool), { recursive: true });
    }
    const qtBaseline = readFileSync(join(repoCopy, "qt6ct/qt6ct.conf"), "utf8");

    // Simulate stow symlinks in homeCfg.
    mkdirSync(join(homeCfg, "qt6ct/colors"), { recursive: true });
    mkdirSync(join(homeCfg, "qt6ct/qss"), { recursive: true });
    mkdirSync(join(homeCfg, "swaylock"), { recursive: true });
    mkdirSync(join(homeCfg, "rofi"), { recursive: true });
    mkdirSync(join(homeCfg, "waybar"), { recursive: true });
    mkdirSync(join(homeCfg, "mango"), { recursive: true });
    mkdirSync(join(homeCfg, "hypr"), { recursive: true });
    const symlinkAll = (srcDir, dstDir) => {
      spawnSync("sh", ["-c", `for f in "$1"/*; do [ -f "$f" ] && ln -s "$f" "$2/$(basename "$f")"; done`, "sh", srcDir, dstDir]);
    };
    symlinkAll(join(repoCopy, "qt6ct"), join(homeCfg, "qt6ct"));
    symlinkAll(join(repoCopy, "qt6ct/colors"), join(homeCfg, "qt6ct/colors"));
    symlinkAll(join(repoCopy, "qt6ct/qss"), join(homeCfg, "qt6ct/qss"));
    symlinkAll(join(repoCopy, "swaylock"), join(homeCfg, "swaylock"));
    symlinkAll(join(repoCopy, "rofi"), join(homeCfg, "rofi"));
    symlinkAll(join(repoCopy, "waybar"), join(homeCfg, "waybar"));
    symlinkAll(join(repoCopy, "mango"), join(homeCfg, "mango"));
    symlinkAll(join(repoCopy, "hypr"), join(homeCfg, "hypr"));

    const fakeBin = join(dir, "fakebin");
    const sysCalls = join(dir, "systemctl.calls");
    const compCalls = join(dir, "comp.calls");
    mkdirSync(fakeBin, { recursive: true });
    writeFileSync(join(fakeBin, "systemctl"), `#!/bin/sh\necho "$*" >> "${sysCalls}"\nexit 0\n`, { mode: 0o755 });
    writeFileSync(join(fakeBin, "mmsg"), `#!/bin/sh\necho "mmsg $*" >> "${compCalls}"\nexit 0\n`, { mode: 0o755 });
    writeFileSync(join(fakeBin, "hyprctl"), `#!/bin/sh\necho "hyprctl $*" >> "${compCalls}"\nexit 0\n`, { mode: 0o755 });
    const run = (arg, extraEnv = {}) => {
      const env = Object.assign({}, process.env, {
        XDG_CONFIG_HOME: homeCfg,
        PATH: `${fakeBin}:${process.env.PATH}`,
      });
      delete env.SHELLF_DRY_RUN;
      delete env.MANGO_INSTANCE_SIGNATURE;
      delete env.HYPRLAND_INSTANCE_SIGNATURE;
      Object.assign(env, extraEnv);
      return spawnSync("sh", [SYNC_SH, arg], { env, encoding: "utf8" });
    };

    // Dark switch (verifies active waybar.service reload, lxqt-policykit.service try-restart, and compositor border/reload via stubs, never live host).
    let r = run("dark", { MANGO_INSTANCE_SIGNATURE: "stub-mango", HYPRLAND_INSTANCE_SIGNATURE: "stub-hypr" });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(lstatSync(join(homeCfg, "qt6ct/qt6ct.conf")).isSymbolicLink(), false);
    assert.match(readFileSync(join(homeCfg, "qt6ct/qt6ct.conf"), "utf8"), new RegExp(`^color_scheme_path=${homeCfg}/qt6ct/colors/shellf-dark\\.conf$`, "m"));
    assert.equal(readFileSync(join(repoCopy, "qt6ct/qt6ct.conf"), "utf8"), qtBaseline);
    assert.equal(readlinkSync(join(homeCfg, "swaylock/config")), "config-dark");
    assert.equal(readlinkSync(join(homeCfg, "rofi/colors.rasi")), "colors-dark.rasi");
    assert.equal(readlinkSync(join(homeCfg, "waybar/colors.css")), "colors-dark.css");
    assert.equal(readlinkSync(join(homeCfg, "mango/colors.conf")), "colors-dark.conf");
    assert.equal(readlinkSync(join(homeCfg, "hypr/colors.lua")), "colors-dark.lua");
    assert.match(readFileSync(sysCalls, "utf8"), /--user reload waybar\.service/);
    assert.match(readFileSync(sysCalls, "utf8"), /--user try-restart lxqt-policykit\.service/);
    assert.match(readFileSync(compCalls, "utf8"), /^mmsg dispatch reload_config$/m);
    const tokensNow = JSON.parse(readFileSync(join(ROOT, "presentation/ui/tokens.json"), "utf8"));
    assert.equal(readlinkSync(join(homeCfg, "hypr/hyprlock-colors.conf")), "hyprlock-colors-dark.conf");
    const darkFocusHex = hexRgb(tokensNow.schemes.dark.color.accent);
    assert.ok(readFileSync(compCalls, "utf8").split("\n").includes(`hyprctl eval hl.config({ general = { col = { active_border = 'rgba(${darkFocusHex}ff)' } } })`));

    // No-op re-sync on same scheme must NOT restart lxqt-policykit.service or reload compositors, nor in dryRun.
    writeFileSync(sysCalls, "");
    writeFileSync(compCalls, "");
    r = run("dark", { MANGO_INSTANCE_SIGNATURE: "stub-mango", HYPRLAND_INSTANCE_SIGNATURE: "stub-hypr" });
    assert.equal(r.status, 0, r.stderr);
    assert.doesNotMatch(readFileSync(sysCalls, "utf8"), /try-restart lxqt-policykit\.service/);
    assert.equal(readFileSync(compCalls, "utf8"), "");
    r = run("light", { SHELLF_DRY_RUN: "1", MANGO_INSTANCE_SIGNATURE: "stub-mango", HYPRLAND_INSTANCE_SIGNATURE: "stub-hypr" });
    assert.equal(r.status, 0, r.stderr);
    assert.doesNotMatch(readFileSync(sysCalls, "utf8"), /try-restart lxqt-policykit\.service/);
    assert.equal(readFileSync(compCalls, "utf8"), "");

    // External user symlinks must NOT be clobbered by sync-theme.sh.
    const extTarget = join(dir, "user-custom-swaylock");
    writeFileSync(extTarget, "color=123456\n");
    unlinkSync(join(homeCfg, "swaylock/config"));
    symlinkSync(extTarget, join(homeCfg, "swaylock/config"));
    r = run("light");
    assert.equal(r.status, 0, r.stderr);
    assert.equal(readlinkSync(join(homeCfg, "swaylock/config")), extTarget);
    unlinkSync(join(homeCfg, "swaylock/config"));
    symlinkSync("config-light", join(homeCfg, "swaylock/config"));

    // Custom qt6ct.conf merely mentioning shellf-light.conf in a comment must stay untouched.
    const commentQt = join(dir, "comment-qt");
    mkdirSync(join(commentQt, "qt6ct/colors"), { recursive: true });
    writeFileSync(join(commentQt, "qt6ct/colors/shellf-dark.conf"), "[ColorScheme]\n");
    writeFileSync(join(commentQt, "qt6ct/qt6ct.conf"), "# formerly color_scheme_path=/x/shellf-light.conf\ncolor_scheme_path=/user/custom.conf\n");
    r = spawnSync("sh", [SYNC_SH, "dark"], { env: Object.assign({}, process.env, { XDG_CONFIG_HOME: commentQt, PATH: `${fakeBin}:${process.env.PATH}` }), encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    assert.match(readFileSync(join(commentQt, "qt6ct/qt6ct.conf"), "utf8"), /color_scheme_path=\/user\/custom\.conf/);

    // Light switch
    r = run("light");
    assert.equal(r.status, 0, r.stderr);
    assert.match(readFileSync(join(homeCfg, "qt6ct/qt6ct.conf"), "utf8"), new RegExp(`^color_scheme_path=${homeCfg}/qt6ct/colors/shellf-light\\.conf$`, "m"));
    assert.equal(readlinkSync(join(homeCfg, "swaylock/config")), "config-light");
    assert.equal(readlinkSync(join(homeCfg, "rofi/colors.rasi")), "colors-light.rasi");
    assert.equal(readlinkSync(join(homeCfg, "waybar/colors.css")), "colors-light.css");

    // Non-symlink custom swaylock/config & waybar/colors.css are left untouched.
    rmSync(join(homeCfg, "swaylock/config"));
    writeFileSync(join(homeCfg, "swaylock/config"), "color=123456\n");
    rmSync(join(homeCfg, "waybar/colors.css"));
    writeFileSync(join(homeCfg, "waybar/colors.css"), "/* user custom */\n");
    r = run("dark");
    assert.equal(r.status, 0, r.stderr);
    assert.equal(lstatSync(join(homeCfg, "swaylock/config")).isSymbolicLink(), false);
    assert.equal(readFileSync(join(homeCfg, "swaylock/config"), "utf8"), "color=123456\n");
    assert.equal(lstatSync(join(homeCfg, "waybar/colors.css")).isSymbolicLink(), false);
    assert.equal(readFileSync(join(homeCfg, "waybar/colors.css"), "utf8"), "/* user custom */\n");

    // Unrelated user qt6ct.conf is left untouched.
    writeFileSync(join(homeCfg, "qt6ct/qt6ct.conf"), "[Appearance]\ncolor_scheme_path=/tmp/custom.conf\n");
    r = run("dark");
    assert.equal(r.status, 0, r.stderr);
    assert.match(readFileSync(join(homeCfg, "qt6ct/qt6ct.conf"), "utf8"), /\/tmp\/custom\.conf/);

    // Empty XDG_CONFIG_HOME (standalone shellf install): graceful no-op, exit 0.
    const emptyCfg = join(dir, "empty-cfg");
    mkdirSync(emptyCfg);
    r = spawnSync("sh", [SYNC_SH, "dark"], {
      env: { PATH: process.env.PATH, XDG_CONFIG_HOME: emptyCfg, SHELLF_GREETER_DIR: process.env.SHELLF_GREETER_DIR },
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

test("externalThemes & sync-theme.sh --regen: preserves symlinks when unchanged, regenerates from modified tokens, and keeps user/standalone files safe", NEED_DOTFILES, () => {
  const tokens = JSON.parse(readFileSync(join(ROOT, "presentation/ui/tokens.json"), "utf8"));
  const sameRes = serializeBundle(tokens);
  assert.equal(sameRes.ok, true);
  assert.equal((sameRes.bundle.match(/<<<SHELLF_FILE /g) || []).length, managedThemeFiles().regenWhitelist.length);
  assert.equal(serializeBundle({ version: 99 }).ok, false);

  const dir = mkdtempSync(join(tmpdir(), "shellf-themeregen-"));
  try {
    const repoCopy = join(dir, "repo-cfg");
    const homeCfg = join(dir, "xdg-cfg");
    mkdirSync(repoCopy, { recursive: true });
    mkdirSync(homeCfg, { recursive: true });

    for (const tool of ["qt6ct", "swaylock", "rofi", "waybar", "mango", "hypr"]) {
      cpSync(STOW(tool, ".config", tool), join(repoCopy, tool), { recursive: true });
    }
    mkdirSync(join(homeCfg, "qt6ct/colors"), { recursive: true });
    mkdirSync(join(homeCfg, "qt6ct/qss"), { recursive: true });
    mkdirSync(join(homeCfg, "swaylock"), { recursive: true });
    mkdirSync(join(homeCfg, "rofi"), { recursive: true });
    mkdirSync(join(homeCfg, "waybar"), { recursive: true });
    mkdirSync(join(homeCfg, "mango"), { recursive: true });
    mkdirSync(join(homeCfg, "hypr"), { recursive: true });
    const symlinkAll = (srcDir, dstDir) => {
      spawnSync("sh", ["-c", `for f in "$1"/*; do [ -f "$f" ] && ln -s "$f" "$2/$(basename "$f")"; done`, "sh", srcDir, dstDir]);
    };
    symlinkAll(join(repoCopy, "qt6ct"), join(homeCfg, "qt6ct"));
    symlinkAll(join(repoCopy, "qt6ct/colors"), join(homeCfg, "qt6ct/colors"));
    symlinkAll(join(repoCopy, "qt6ct/qss"), join(homeCfg, "qt6ct/qss"));
    symlinkAll(join(repoCopy, "swaylock"), join(homeCfg, "swaylock"));
    symlinkAll(join(repoCopy, "rofi"), join(homeCfg, "rofi"));
    symlinkAll(join(repoCopy, "waybar"), join(homeCfg, "waybar"));
    symlinkAll(join(repoCopy, "mango"), join(homeCfg, "mango"));
    symlinkAll(join(repoCopy, "hypr"), join(homeCfg, "hypr"));

    const fakeBin = join(dir, "fakebin");
    mkdirSync(fakeBin, { recursive: true });
    writeFileSync(join(fakeBin, "systemctl"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
    writeFileSync(join(fakeBin, "mmsg"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
    writeFileSync(join(fakeBin, "hyprctl"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
    const runRegen = (scheme, bundle, cfgDir = homeCfg) => {
      const env = Object.assign({}, process.env, {
        XDG_CONFIG_HOME: cfgDir,
        PATH: `${fakeBin}:${process.env.PATH}`,
      });
      delete env.MANGO_INSTANCE_SIGNATURE;
      delete env.HYPRLAND_INSTANCE_SIGNATURE;
      return spawnSync("sh", [SYNC_SH, scheme, "--regen"], { env, input: bundle, encoding: "utf8" });
    };

    // Unchanged tokens: symlinks to stow remain intact.
    let r = runRegen("light", sameRes.bundle);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(lstatSync(join(homeCfg, "swaylock/config-light")).isSymbolicLink(), true);
    assert.equal(lstatSync(join(homeCfg, "rofi/colors-light.rasi")).isSymbolicLink(), true);
    assert.equal(lstatSync(join(homeCfg, "waybar/colors-light.css")).isSymbolicLink(), true);
    assert.equal(lstatSync(join(homeCfg, "mango/colors-light.conf")).isSymbolicLink(), true);
    assert.equal(lstatSync(join(homeCfg, "hypr/colors-light.lua")).isSymbolicLink(), true);

    // Modified notice & accent colors: replaces target files atomically without mutating repoCopy, and keeps custom files untouched.
    const edited = JSON.parse(JSON.stringify(tokens));
    edited.schemes.light.color.alt = "#00AA88";
    edited.schemes.dark.color.alt = "#00AA88";
    edited.schemes.dark.color.accent = "#22CC99";
    const modRes = serializeBundle(edited);
    assert.equal(modRes.ok, true);

    // Custom user file without generator header stays untouched.
    writeFileSync(join(homeCfg, "rofi/colors-light.rasi"), "/* user custom rofi */\n");

    const repoSwaylockBefore = readFileSync(join(repoCopy, "swaylock/config-dark"), "utf8");
    const repoWaybarBefore = readFileSync(join(repoCopy, "waybar/colors-dark.css"), "utf8");
    const repoMangoBefore = readFileSync(join(repoCopy, "mango/colors-dark.conf"), "utf8");
    r = runRegen("dark", modRes.bundle);
    assert.equal(r.status, 0, r.stderr);

    assert.equal(lstatSync(join(homeCfg, "swaylock/config-dark")).isSymbolicLink(), false);
    assert.equal(lstatSync(join(homeCfg, "rofi/colors-dark.rasi")).isSymbolicLink(), false);
    assert.equal(lstatSync(join(homeCfg, "waybar/colors-dark.css")).isSymbolicLink(), false);
    assert.equal(lstatSync(join(homeCfg, "mango/colors-dark.conf")).isSymbolicLink(), false);
    assert.equal(lstatSync(join(homeCfg, "hypr/colors-dark.lua")).isSymbolicLink(), false);
    assert.match(readFileSync(join(homeCfg, "swaylock/config-dark"), "utf8"), /^key-hl-color=00aa88$/m);
    assert.match(readFileSync(join(homeCfg, "rofi/colors-dark.rasi"), "utf8"), /^\s*alt:\s*#00AA88;$/m);
    assert.match(readFileSync(join(homeCfg, "waybar/colors-dark.css"), "utf8"), /@define-color accent #00AA88;/);
    assert.match(readFileSync(join(homeCfg, "mango/colors-dark.conf"), "utf8"), /^focus_color=0x22cc99ff$/m);
    assert.match(readFileSync(join(homeCfg, "hypr/colors-dark.lua"), "utf8"), /active_border = "rgba\(22cc99ff\)"/);
    assert.match(readFileSync(join(homeCfg, "qt6ct/qt6ct.conf"), "utf8"), new RegExp(`^color_scheme_path=${homeCfg}/qt6ct/colors/shellf-dark\\.conf$`, "m"));
    assert.match(readFileSync(join(homeCfg, "rofi/colors-light.rasi"), "utf8"), /user custom rofi/);
    assert.equal(readFileSync(join(repoCopy, "swaylock/config-dark"), "utf8"), repoSwaylockBefore);
    assert.equal(readFileSync(join(repoCopy, "waybar/colors-dark.css"), "utf8"), repoWaybarBefore);
    assert.equal(readFileSync(join(repoCopy, "mango/colors-dark.conf"), "utf8"), repoMangoBefore);
    assert.equal(readlinkSync(join(homeCfg, "swaylock/config")), "config-dark");
    assert.equal(readlinkSync(join(homeCfg, "rofi/colors.rasi")), "colors-dark.rasi");
    assert.equal(readlinkSync(join(homeCfg, "waybar/colors.css")), "colors-dark.css");
    assert.equal(readlinkSync(join(homeCfg, "mango/colors.conf")), "colors-dark.conf");
    assert.equal(readlinkSync(join(homeCfg, "hypr/colors.lua")), "colors-dark.lua");

    // Empty XDG_CONFIG_HOME (standalone install): creates nothing, exits 0.
    const emptyCfg = join(dir, "empty-regen");
    mkdirSync(emptyCfg);
    r = runRegen("dark", modRes.bundle, emptyCfg);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(existsSync(join(emptyCfg, "swaylock")), false);

    // Truncated bundle (missing <<<SHELLF_END>>>) fails non-zero cleanly without leaving temp/target corruption.
    const trunc = modRes.bundle.slice(0, modRes.bundle.lastIndexOf("<<<SHELLF_END>>>"));
    r = runRegen("light", trunc);
    assert.notEqual(r.status, 0);

    // Broken user symlink is never overwritten during --regen.
    unlinkSync(join(homeCfg, "waybar/colors-light.css"));
    symlinkSync("/nonexistent/user-colors", join(homeCfg, "waybar/colors-light.css"));
    r = runRegen("light", modRes.bundle);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(readlinkSync(join(homeCfg, "waybar/colors-light.css")), "/nonexistent/user-colors");

    // Final <<<SHELLF_END>>> without trailing newline still completes cleanly.
    const noNl = modRes.bundle.replace(/\n$/, "");
    r = runRegen("dark", noNl);
    assert.equal(r.status, 0, r.stderr);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("sync-lock-bg.sh & lock.sh: blur-cache lifecycle, no-op without ffmpeg, and swaylock arg selection", NEED_DOTFILES, () => {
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
      env: { PATH: minBin, XDG_CACHE_HOME: cache, HOME: dir, SHELLF_GREETER_DIR: process.env.SHELLF_GREETER_DIR },
      encoding: "utf8",
    });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(existsSync(join(cache, "shellf/lock-wallpaper.png")), false);

    // Clear when already empty -> exit 0.
    r = spawnSync("sh", [SYNC_LOCK_BG_SH, "--clear"], {
      env: { PATH: minBin, XDG_CACHE_HOME: cache, HOME: dir, SHELLF_GREETER_DIR: process.env.SHELLF_GREETER_DIR },
      encoding: "utf8",
    });
    assert.equal(r.status, 0, r.stderr);

    // Leading-dash filename without ffmpeg still exits 0 safely, and directory arg is ignored.
    const dashImg = join(dir, "-odd.png");
    writeFileSync(dashImg, "not-an-image");
    r = spawnSync("sh", [SYNC_LOCK_BG_SH, dashImg], { env: { PATH: minBin, XDG_CACHE_HOME: cache, HOME: dir, SHELLF_GREETER_DIR: process.env.SHELLF_GREETER_DIR }, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    r = spawnSync("sh", [SYNC_LOCK_BG_SH, dir], { env: { PATH: process.env.PATH, XDG_CACHE_HOME: cache, HOME: dir, SHELLF_GREETER_DIR: process.env.SHELLF_GREETER_DIR }, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);

    // Always test lock.sh with stub swaylock/pgrep even if ffmpeg is absent.
    const lockBin = join(dir, "lockbin");
    const lockLog = join(dir, "swaylock.log");
    const outPng = join(cache, "shellf/lock-wallpaper.png");
    mkdirSync(lockBin, { recursive: true });
    writeFileSync(join(lockBin, "swaylock"), `#!/bin/sh\necho "$*" >> "${lockLog}"\n`);
    writeFileSync(join(lockBin, "pgrep"), "#!/bin/sh\nexit 1\n");
    chmodSync(join(lockBin, "swaylock"), 0o755);
    chmodSync(join(lockBin, "pgrep"), 0o755);

    if (hasBin("ffmpeg")) {
      const srcImg = join(dir, "wall.png");
      const gen = spawnSync("ffmpeg", ["-nostdin", "-v", "error", "-y", "-f", "lavfi", "-i", "color=c=#224466:s=320x200", "-frames:v", "1", srcImg], { encoding: "utf8" });
      assert.equal(gen.status, 0, gen.stderr);

      // Missing ffmpeg on PATH -> graceful exit 0, no cache created.
      r = spawnSync("sh", [SYNC_LOCK_BG_SH, srcImg], {
        env: { PATH: minBin, XDG_CACHE_HOME: cache, HOME: dir, SHELLF_GREETER_DIR: process.env.SHELLF_GREETER_DIR },
        encoding: "utf8",
      });
      assert.equal(r.status, 0, r.stderr);
      assert.equal(existsSync(outPng), false);

      // With ffmpeg -> renders cached PNG and stamp, including leading-dash path.
      r = spawnSync("sh", [SYNC_LOCK_BG_SH, srcImg], {
        env: { PATH: process.env.PATH, XDG_CACHE_HOME: cache, HOME: dir, SHELLF_GREETER_DIR: process.env.SHELLF_GREETER_DIR },
        encoding: "utf8",
      });
      assert.equal(r.status, 0, r.stderr);
      assert.equal(existsSync(outPng), true);
      const firstMtime = statSync(outPng).mtimeMs;

      // Second run with unchanged image is a cache hit (mtime unchanged).
      r = spawnSync("sh", [SYNC_LOCK_BG_SH, srcImg], {
        env: { PATH: process.env.PATH, XDG_CACHE_HOME: cache, HOME: dir, SHELLF_GREETER_DIR: process.env.SHELLF_GREETER_DIR },
        encoding: "utf8",
      });
      assert.equal(r.status, 0, r.stderr);
      assert.equal(statSync(outPng).mtimeMs, firstMtime);

      const dashReal = join(dir, "-real.png");
      cpSync(srcImg, dashReal);
      r = spawnSync("sh", [SYNC_LOCK_BG_SH, dashReal], {
        env: { PATH: process.env.PATH, XDG_CACHE_HOME: cache, HOME: dir, SHELLF_GREETER_DIR: process.env.SHELLF_GREETER_DIR },
        encoding: "utf8",
      });
      assert.equal(r.status, 0, r.stderr);
    } else {
      mkdirSync(join(cache, "shellf"), { recursive: true });
      writeFileSync(outPng, "stub");
    }

    r = spawnSync("sh", [LOCK_SH], {
      env: { PATH: `${lockBin}:${process.env.PATH}`, XDG_CACHE_HOME: cache, HOME: dir, SHELLF_GREETER_DIR: process.env.SHELLF_GREETER_DIR },
      encoding: "utf8",
    });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(readFileSync(lockLog, "utf8").trim(), `--daemonize -i ${outPng} -s fill`);

    // --clear deletes cache, and lock.sh falls back to --daemonize.
    r = spawnSync("sh", [SYNC_LOCK_BG_SH, "--clear"], {
      env: { PATH: process.env.PATH, XDG_CACHE_HOME: cache, HOME: dir, SHELLF_GREETER_DIR: process.env.SHELLF_GREETER_DIR },
      encoding: "utf8",
    });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(existsSync(outPng), false);

    writeFileSync(lockLog, "");
    r = spawnSync("sh", [LOCK_SH], {
      env: { PATH: `${lockBin}:${process.env.PATH}`, XDG_CACHE_HOME: cache, HOME: dir, SHELLF_GREETER_DIR: process.env.SHELLF_GREETER_DIR },
      encoding: "utf8",
    });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(readFileSync(lockLog, "utf8").trim(), "--daemonize");

    // When pgrep reports swaylock running, lock.sh exits 0 without invoking swaylock.
    writeFileSync(join(lockBin, "pgrep"), "#!/bin/sh\nexit 0\n");
    writeFileSync(lockLog, "");
    r = spawnSync("sh", [LOCK_SH], {
      env: { PATH: `${lockBin}:${process.env.PATH}`, XDG_CACHE_HOME: cache, HOME: dir, SHELLF_GREETER_DIR: process.env.SHELLF_GREETER_DIR },
      encoding: "utf8",
    });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(readFileSync(lockLog, "utf8"), "");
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
  const { serializeBundle, qt6ctScheme } = await import("../../model/externalThemes.mjs");
  const lightAccent = qt6ctScheme({
    ink: "#111111", plate: "#ffffff", plateHover: "#eeeeee", plateBorder: "#cccccc", divider: "#dddddd",
    noticeInk: "#ffffff", bar: "#f5f5f5", shadow: "#33000000", notice: "#0055ff", warning: "#cc8800",
    plateRecess: "#f0f0f0", clock: "#111111", clockInk: "#ffffff", inkMuted: "#666666", inkGhost: "#999999",
    focus: "#112233", accentInk: "#ffffff", info: "#008877",
  }, "light").match(/^active_colors=(.+)$/m)[1].split(",")[21].trim();
  const darkAccent = qt6ctScheme({
    ink: "#eeeeee", plate: "#1e1e1e", plateHover: "#2a2a2a", plateBorder: "#333333", divider: "#444444",
    noticeInk: "#000000", bar: "#121212", shadow: "#88000000", notice: "#4488ff", warning: "#eeaa22",
    plateRecess: "#161616", clock: "#eeeeee", clockInk: "#111111", inkMuted: "#999999", inkGhost: "#666666",
    focus: "#ff5a1f", accentInk: "#000000", info: "#44ccbb",
  }, "dark").match(/^active_colors=(.+)$/m)[1].split(",")[21].trim();
  assert.equal(lightAccent, "#ff112233");
  assert.equal(darkAccent, "#ffff5a1f");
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
  assert.match(res.bundle, /font:\s*"Inter 12";/);
  assert.match(res.bundle, /key-hl-color=0055ff/);
  assert.match(res.bundle, /key-hl-color=4488ff/);
  assert.match(res.bundle, /accent:\s*#0055FF;/);
  assert.match(res.bundle, /accent:\s*#4488FF;/);
  assert.match(res.bundle, /@define-color accent #0055FF;/);
  assert.match(res.bundle, /@define-color accent #4488FF;/);
});

test("THEME_TARGETS matches sync-theme.sh --regen whitelist and install.sh managed_theme_file()", NEED_DOTFILES, async () => {
  const { managedThemeFiles } = await import("../../model/externalThemes.mjs");
  const { regenWhitelist, variantHomePaths, symlinkTargets } = managedThemeFiles();

  const syncText = readFileSync(SYNC_SH, "utf8");
  const regenCase = syncText.match(/case "\$th_rel" in\n([\s\S]*?)\n\s*;;/);
  assert.ok(regenCase, "sync-theme.sh --regen whitelist case block missing");
  const syncAllowed = regenCase[1]
    .replace(/\\\n/g, "")
    .replace(/\)\s*$/, "")
    .split("|")
    .map((s) => s.trim())
    .filter(Boolean)
    .sort();
  assert.deepEqual(syncAllowed, regenWhitelist.slice().sort());

  const installText = readFileSync(join(DOTFILES ?? "/nonexistent", "install.sh"), "utf8");
  const fnMatch = installText.match(/managed_theme_file\(\)\s*\{([\s\S]*?)\n\}/);
  assert.ok(fnMatch, "install.sh managed_theme_file() missing");
  const fnBody = fnMatch[1];

  for (const sym of symlinkTargets) {
    assert.ok(fnBody.includes(`${sym.rel})`), `install.sh missing symlink case ${sym.rel}`);
    for (const ch of sym.choices) {
      assert.ok(fnBody.includes(`"$dest" = ${ch}`), `install.sh missing choice ${ch} for ${sym.rel}`);
    }
  }
  const variantMatch = fnBody.match(/(\.config\/qt6ct\/qt6ct\.conf[\s\S]*?)\)\n\s*\[\s*-f\s*"\$target"/);
  assert.ok(variantMatch, "install.sh regular managed file case missing");
  const installVariants = variantMatch[1]
    .replace(/\\\n/g, "")
    .split("|")
    .map((s) => s.trim())
    .filter(Boolean)
    .sort();
  assert.deepEqual(installVariants, variantHomePaths.slice().sort());
});

test("themeState reducer: startup ordering, saved state override, pre-startup user toggle, and resync", async () => {
  const { initialState, reduce } = await import("../../model/themeState.mjs");

  // Startup waits until enabled, tokensReady, and savedRead are all satisfied.
  let st = initialState("light", true, true);
  let r = reduce(st, { type: "boot", savedScheme: "dark", hasStateDir: true }, false);
  assert.equal(r.state.scheme, "dark");
  assert.equal(r.state.startupSynced, false);
  assert.equal(r.submit, null);

  r = reduce(r.state, { type: "enabled", value: true }, false);
  assert.equal(r.state.startupSynced, false);
  assert.equal(r.submit, null);

  r = reduce(r.state, { type: "tokensFinished" }, false);
  assert.equal(r.state.startupSynced, true);
  assert.deepEqual(r.submit, { scheme: "dark", regen: true });

  // User toggle updates scheme, persists, and syncs without regenerating templates.
  r = reduce(r.state, { type: "userApply", scheme: "light" }, false);
  assert.equal(r.state.scheme, "light");
  assert.equal(r.persist, "light");
  assert.deepEqual(r.submit, { scheme: "light", regen: false });

  // Config defaultSchemeChanged after startup overrides scheme and triggers regen.
  r = reduce(r.state, { type: "defaultSchemeChanged", scheme: "dark" }, false);
  assert.equal(r.state.scheme, "dark");
  assert.equal(r.persist, "dark");
  assert.deepEqual(r.submit, { scheme: "dark", regen: true });

  // Explicit resync with externalThemePath reloads tokens first, then submits regen on finish.
  r = reduce(r.state, { type: "resync" }, false);
  assert.equal(r.reloadTokens, true);
  assert.equal(r.submit, null);
  r = reduce(r.state, { type: "tokensFinished" }, false);
  assert.deepEqual(r.submit, { scheme: "dark", regen: true });

  // Pre-startup user toggle wins over savedScheme once startup completes.
  st = initialState("light", true, false);
  r = reduce(st, { type: "userApply", scheme: "dark" }, false);
  assert.equal(r.state.userToggled, true);
  r = reduce(r.state, { type: "boot", savedScheme: "light", hasStateDir: true }, false);
  r = reduce(r.state, { type: "enabled", value: true }, false);
  assert.equal(r.state.scheme, "dark");
  assert.deepEqual(r.submit, { scheme: "dark", regen: false });

  // dryRun suppresses persist and submit side effects.
  r = reduce(r.state, { type: "userApply", scheme: "light" }, true);
  assert.equal(r.state.scheme, "light");
  assert.equal(r.persist, "");
  assert.equal(r.submit, null);
});
