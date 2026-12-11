// Pure: renders external tool theme files (qt6ct, rofi, waybar, mango, hypr, hyprlock)
// from presentation/ui/tokens.json (or an external-theme JSON). Shared by
// scripts/gen-themes.mjs and ThemeModel.qml at runtime (no Qt.*, no Node built-ins,
// no object spread, no imports from presentation/).

import { shiftLightness } from "./palette.mjs";

const SCHEMES = ["light", "dark"];
const DEFAULT_SCHEME = "light";
const COLOR = /^#([0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

// "#RRGGBB" or "#AARRGGBB" (Qt's order) → { r, g, b, a } in 0..255, or null.
function parseColor(s) {
  if (typeof s !== "string" || !COLOR.test(s)) return null;
  const h = s.slice(1);
  const n = (i) => parseInt(h.slice(i, i + 2), 16);
  return h.length === 6 ? { r: n(0), g: n(2), b: n(4), a: 255 } : { a: n(0), r: n(2), g: n(4), b: n(6) };
}

// Normalize either a skin-agnostic external-theme.json or shellf's tokens.json (the 21
// Grimoire roles: ground surface recess well wellInk alt altInk ink inkMuted inkGhost line
// frame accent accentInk critical criticalInk ok warn notice magic info) into the internal color
// structure used by the renderers below. Each pick lists the Grimoire role first; the
// older names after it keep hand-written external-theme files working.
function normalizeSchemeColors(rawColors, scheme) {
  if (!isObj(rawColors)) throw new Error(`schemes.${scheme}: missing color map`);
  const pick = (...keys) => {
    for (let i = 0; i < keys.length; i++) {
      const v = rawColors[keys[i]];
      if (v !== undefined) return v;
    }
    return undefined;
  };
  const ink = pick("ink", "fg", "text");
  const inkMuted = pick("inkMuted", "fgMuted", "textMuted", "ink", "fg", "text");
  const accent = pick("accent", "warning");
  const accentInk = pick("accentInk", "warningInk", "ink", "fg", "text");
  const out = {
    // Grimoire roles, passed through (renderers that speak the new vocabulary use these).
    ground: pick("ground", "bar", "bg"),
    surface: pick("surface", "fill", "plate", "panel", "bar", "bg"),
    recess: pick("recess", "fillRecess", "plateRecess", "surfaceRecess", "bg", "bar"),
    well: pick("well", "invertedFill", "clock", "tooltipBg", "surface", "fill", "plate", "panel"),
    wellInk: pick("wellInk", "invertedInk", "clockInk", "tooltipFg", "ink", "fg", "text"),
    alt: pick("alt", "altFill", "notice", "secondaryAccent", "accent"),
    altInk: pick("altInk", "altFillInk", "noticeInk", "secondaryAccentInk", "ink", "fg", "text"),
    ink,
    inkMuted,
    inkGhost: pick("inkGhost", "textGhost", "fgMuted", "textMuted", "inkMuted"),
    line: pick("line", "divider", "border", "fillBorder", "plateBorder"),
    frame: pick("frame", "fillBorder", "plateBorder", "border", "divider"),
    accent,
    accentInk,
    critical: pick("critical"),
    criticalInk: pick("criticalInk", "criticalFg", "criticalText", "ink", "fg", "text"),
    ok: pick("ok", "accent"),
    warn: pick("warn", "warning", "accent"),
    notice: pick("notice", "info", "accent"),
    magic: pick("magic", "accent"),
    info: pick("info", "accent"),
  };
  // Derived names the qt6ct / waybar renderers use.
  out.bar = out.ground;
  out.barBorder = out.frame;
  out.plate = out.surface;
  out.plateHover = out.recess;
  out.plateRecess = out.recess;
  out.plateBorder = out.frame;
  out.divider = out.line;
  out.edgeLine = out.frame;
  out.controlTrack = out.recess;
  out.inkBody = out.ink;
  out.clock = out.well;
  out.clockInk = out.wellInk;
  out.dock = out.well;
  out.dockInk = out.wellInk;
  out.panel = out.surface;
  out.panelInk = out.ink;
  out.panelSub = out.inkMuted;
  out.panelItem = out.recess;
  out.panelItemBorder = out.line;
  out.warnInk = pick("warnInk", "warningInk", "warningFg", "surface", "ground");   // readable on surface, so surface is on it
  out.focus = out.accent;
  out.shadow = out.well;
  for (const [k, v] of Object.entries(out)) {
    if (parseColor(v) === null) throw new Error(`schemes.${scheme}.${k}: missing or invalid color (${JSON.stringify(v)})`);
  }
  return out;
}

function normalizeTheme(raw) {
  if (!isObj(raw)) throw new Error("external theme must be a JSON object");
  if (raw.version !== 1) throw new Error("external theme version must be 1");
  if (!isObj(raw.schemes)) throw new Error("external theme schemes missing");
  const fam = (isObj(raw.type) && isObj(raw.type.family)) ? raw.type.family : (isObj(raw.font) ? raw.font : null);
  if (!fam || typeof fam.ui !== "string" || fam.ui === "" || typeof fam.mono !== "string" || fam.mono === "")
    throw new Error("external theme requires font.ui and font.mono (or type.family)");
  const metricNum = (v, fallback) => Number.isFinite(v) && v >= 0 ? v : fallback;
  const m = isObj(raw.metrics) ? raw.metrics : {};
  const metrics = {
    iconSize: metricNum(m.iconSize, raw.space && raw.space.card ? metricNum(raw.space.card.icon, 22) : 22),
    radius: metricNum(m.radius, raw.radius ? metricNum(raw.radius.plate, 2) : 2),
    summarySize: metricNum(m.summarySize, raw.type && raw.type.size ? metricNum(raw.type.size.cardSummary, 12) : 12),
    bodySize: metricNum(m.bodySize, raw.type && raw.type.size ? metricNum(raw.type.size.cardBody, 11) : 11),
  };
  const schemes = {};
  for (const s of SCHEMES) {
    const entry = raw.schemes[s];
    const colorMap = isObj(entry) && isObj(entry.color) ? entry.color : entry;
    schemes[s] = normalizeSchemeColors(colorMap, s);
  }
  return { family: { ui: fam.ui, mono: fam.mono }, metrics, schemes };
}

const hex2 = (n) => n.toString(16).padStart(2, "0");

function mustColor(colors, role) {
  const c = parseColor(colors[role]);
  if (!c) throw new Error(`missing or invalid brut color role "${role}"`);
  return c;
}

// Qt / qt6ct order: #aarrggbb
function qtArgb(colors, role) {
  const c = mustColor(colors, role);
  return `#${hex2(c.a)}${hex2(c.r)}${hex2(c.g)}${hex2(c.b)}`;
}

// CSS hex order: #RRGGBB or #RRGGBBAA
function cssHex(colors, role) {
  const c = mustColor(colors, role);
  return (c.a === 255
    ? `#${hex2(c.r)}${hex2(c.g)}${hex2(c.b)}`
    : `#${hex2(c.r)}${hex2(c.g)}${hex2(c.b)}${hex2(c.a)}`).toUpperCase();
}

// 8-digit lowercase rrggbbaa for MangoWC (0xrrggbbaa) and Hyprland ("rgba(rrggbbaa)").
function rgbaHex(colors, role) {
  const c = mustColor(colors, role);
  return `${hex2(c.r)}${hex2(c.g)}${hex2(c.b)}${hex2(c.a)}`;
}

// 22 QPalette::ColorRole slots (0..21: WindowText .. PlaceholderText, Accent).
export function qt6ctScheme(colors, scheme) {
  const q = (role) => qtArgb(colors, role);
  const active = [
    q("ink"),          // 0  WindowText
    q("plate"),        // 1  Button
    q("plateHover"),   // 2  Light
    q("plate"),        // 3  Midlight
    q("plateBorder"),  // 4  Dark
    q("divider"),      // 5  Mid
    q("ink"),          // 6  Text
    q("altInk"),       // 7  BrightText
    q("ink"),          // 8  ButtonText
    q("plate"),        // 9  Base
    q("bar"),          // 10 Window
    q("shadow"),       // 11 Shadow
    q("focus"),        // 12 Highlight: accent (not alt, which is kept for chosen UI, not general accents)
    q("accentInk"),    // 13 HighlightedText
    q("info"),         // 14 Link
    q("magic"),        // 15 LinkVisited
    q("plateRecess"),  // 16 AlternateBase
    q("bar"),          // 17 NoRole
    q("clock"),        // 18 ToolTipBase
    q("clockInk"),     // 19 ToolTipText
    q("inkMuted"),     // 20 PlaceholderText
    q("focus"),        // 21 Accent
  ];
  const disabled = [
    q("inkMuted"),     // 0  WindowText
    q("plateRecess"),  // 1  Button
    q("plateHover"),   // 2  Light
    q("plateRecess"),  // 3  Midlight
    q("divider"),      // 4  Dark
    q("divider"),      // 5  Mid
    q("inkMuted"),     // 6  Text
    q("altInk"),       // 7  BrightText
    q("inkMuted"),     // 8  ButtonText
    q("plateRecess"),  // 9  Base
    q("bar"),          // 10 Window
    q("shadow"),       // 11 Shadow
    q("plateHover"),   // 12 Highlight
    q("inkMuted"),     // 13 HighlightedText
    q("inkMuted"),     // 14 Link
    q("inkMuted"),     // 15 LinkVisited
    q("plateRecess"),  // 16 AlternateBase
    q("bar"),          // 17 NoRole
    q("clock"),        // 18 ToolTipBase
    q("inkMuted"),     // 19 ToolTipText
    q("inkGhost"),     // 20 PlaceholderText
    q("divider"),      // 21 Accent
  ];
  const inactive = active.slice();
  return [
    `# Generated by scripts/gen-themes.mjs (${scheme})`,
    "[ColorScheme]",
    `active_colors=${active.join(", ")}`,
    `disabled_colors=${disabled.join(", ")}`,
    `inactive_colors=${inactive.join(", ")}`,
    "",
  ].join("\n");
}

export function qt6ctQss() {
  return [
    "/* Generated by scripts/gen-themes.mjs */",
    "QMainWindow, QDialog {",
    "    background: palette(window);",
    "    color: palette(window-text);",
    "}",
    "QMenuBar {",
    "    background: palette(window);",
    "    border-bottom: 1px solid palette(mid);",
    "    padding: 2px 4px;",
    "}",
    "QMenuBar::item {",
    "    padding: 4px 8px;",
    "    border-radius: 4px;",
    "}",
    "QMenuBar::item:selected {",
    "    background: palette(alternate-base);",
    "}",
    "QToolBar {",
    "    background: palette(window);",
    "    border: none;",
    "    border-bottom: 1px solid palette(mid);",
    "    spacing: 4px;",
    "    padding: 4px 6px;",
    "}",
    "QToolButton {",
    "    background: transparent;",
    "    border: 1px solid transparent;",
    "    border-radius: 4px;",
    "    padding: 4px 6px;",
    "}",
    "QToolButton:hover {",
    "    background: palette(alternate-base);",
    "}",
    "QToolButton:pressed, QToolButton:checked {",
    "    background: palette(highlight);",
    "    color: palette(highlighted-text);",
    "}",
    "QPushButton, QComboBox, QSpinBox {",
    "    background: palette(button);",
    "    color: palette(button-text);",
    "    border: 1px solid palette(mid);",
    "    border-radius: 4px;",
    "    padding: 4px 10px;",
    "}",
    "QPushButton:hover, QComboBox:hover {",
    "    background: palette(alternate-base);",
    "}",
    "QLineEdit, QPlainTextEdit, QTextEdit {",
    "    background: palette(base);",
    "    color: palette(text);",
    "    border: 1px solid palette(mid);",
    "    border-radius: 4px;",
    "    padding: 4px 8px;",
    "}",
    "QLineEdit:focus, QPlainTextEdit:focus, QTextEdit:focus, QPushButton:focus {",
    "    border: 2px solid palette(accent);",
    "}",
    "QTabWidget::pane {",
    "    border: none;",
    "    background: palette(base);",
    "}",
    "QTabBar::tab {",
    "    background: palette(window);",
    "    color: palette(placeholder-text);",
    "    border: none;",
    "    border-bottom: 2px solid transparent;",
    "    border-radius: 4px 4px 0px 0px;",
    "    padding: 6px 12px;",
    "    margin-right: 2px;",
    "}",
    "QTabBar::tab:hover {",
    "    background: palette(alternate-base);",
    "    color: palette(text);",
    "}",
    "QTabBar::tab:selected {",
    "    background: palette(base);",
    "    color: palette(text);",
    "    border-bottom: 2px solid palette(accent);",
    "}",
    "QTreeView, QListView, QTableView {",
    "    background: palette(base);",
    "    alternate-background-color: palette(alternate-base);",
    "    border: none;",
    "    outline: none;",
    "    padding: 4px;",
    "}",
    "QTreeView::item, QListView::item {",
    "    border-radius: 4px;",
    "    padding: 4px 6px;",
    "}",
    "QTreeView::item:hover, QListView::item:hover {",
    "    background: palette(alternate-base);",
    "}",
    "QTreeView::item:selected, QListView::item:selected {",
    "    background: palette(highlight);",
    "    color: palette(highlighted-text);",
    "}",
    "QHeaderView::section {",
    "    background: palette(window);",
    "    color: palette(placeholder-text);",
    "    border: none;",
    "    border-bottom: 1px solid palette(mid);",
    "    padding: 5px 8px;",
    "}",
    "QSplitter::handle {",
    "    background: palette(mid);",
    "    width: 1px;",
    "    height: 1px;",
    "}",
    "QStatusBar {",
    "    background: palette(window);",
    "    color: palette(placeholder-text);",
    "    border-top: 1px solid palette(mid);",
    "}",
    "QMenu {",
    "    background: palette(base);",
    "    color: palette(text);",
    "    border: 1px solid palette(mid);",
    "    border-radius: 6px;",
    "    padding: 4px;",
    "}",
    "QMenu::item {",
    "    border-radius: 4px;",
    "    padding: 5px 14px;",
    "}",
    "QMenu::item:selected {",
    "    background: palette(highlight);",
    "    color: palette(highlighted-text);",
    "}",
    "QToolTip {",
    "    background: palette(tool-tip-base);",
    "    color: palette(tool-tip-text);",
    "    border: 1px solid palette(dark);",
    "    border-radius: 4px;",
    "    padding: 4px 6px;",
    "}",
    "QScrollBar:vertical {",
    "    width: 6px;",
    "    background: transparent;",
    "    margin: 2px 0px;",
    "}",
    "QScrollBar:horizontal {",
    "    height: 6px;",
    "    background: transparent;",
    "    margin: 0px 2px;",
    "}",
    "QScrollBar::handle {",
    "    background: palette(mid);",
    "    border-radius: 3px;",
    "    min-height: 24px;",
    "    min-width: 24px;",
    "}",
    "QScrollBar::handle:hover {",
    "    background: palette(highlight);",
    "}",
    "QScrollBar::add-line, QScrollBar::sub-line, QScrollBar::add-page, QScrollBar::sub-page {",
    "    width: 0px;",
    "    height: 0px;",
    "    background: none;",
    "}",
    "",
  ].join("\n");
}

export function qt6ctConf(typeFamily) {
  return [
    "# Generated by scripts/gen-themes.mjs",
    "[Appearance]",
    `color_scheme_path=~/.config/qt6ct/colors/shellf-${DEFAULT_SCHEME}.conf`,
    "custom_palette=true",
    "icon_theme=Papirus",
    "standard_dialogs=default",
    "style=Fusion",
    "",
    "[Fonts]",
    `fixed="${typeFamily.mono},10,-1,5,400,0,0,0,0,0,0,0,0,0,0,1"`,
    `general="${typeFamily.ui},10,-1,5,400,0,0,0,0,0,0,0,0,0,0,1"`,
    "",
    "[Interface]",
    "activate_item_on_single_click=1",
    "buttonbox_layout=0",
    "cursor_flash_time=1000",
    "dialog_buttons_have_icons=1",
    "double_click_interval=400",
    "gui_effects=@Invalid()",
    "keyboard_scheme=2",
    "menus_have_icons=true",
    "show_shortcuts_in_context_menus=true",
    "stylesheets=~/.config/qt6ct/qss/shellf.qss",
    "toolbutton_style=4",
    "underline_shortcut=1",
    "wheel_scroll_lines=3",
    "",
  ].join("\n");
}

// The 21 Grimoire roles as rofi variables (kebab-case), read by rofi/theme.rasi, plus the
// per-scheme dotted header tile (dots-<scheme>.svg, a static file next to theme.rasi).
export function rofiColorsRasi(colors, typeFamily, scheme) {
  const c = (role) => cssHex(colors, role);
  const roles = [
    ["ground", "ground"], ["surface", "surface"], ["recess", "recess"],
    ["well", "well"], ["well-ink", "wellInk"], ["alt", "alt"], ["alt-ink", "altInk"],
    ["ink", "ink"], ["ink-muted", "inkMuted"], ["ink-ghost", "inkGhost"],
    ["line", "line"], ["frame", "frame"], ["accent", "accent"], ["accent-ink", "accentInk"],
    ["critical", "critical"], ["critical-ink", "criticalInk"],
    ["ok", "ok"], ["warn", "warn"], ["notice", "notice"], ["magic", "magic"], ["info", "info"],
  ];
  const lines = [
    `/* Generated by scripts/gen-themes.mjs (${scheme}): Grimoire 21-token palette */`,
    "* {",
    `    font: "${typeFamily.ui} 12";`,
  ];
  for (let i = 0; i < roles.length; i++) lines.push(`    ${roles[i][0]}: ${c(roles[i][1])};`);
  lines.push(`    header-dots: url("dots-${scheme}.svg", none);`, "}", "");
  return lines.join("\n");
}

export function waybarColorsCss(colors, typeFamily, scheme) {
  const c = (role) => cssHex(colors, role);
  return [
    `/* Generated by scripts/gen-themes.mjs (${scheme}) */`,
    `@define-color bar ${c("bar")};`,
    `@define-color bar_border ${c("barBorder")};`,
    `@define-color plate ${c("plate")};`,
    `@define-color plate_hover ${c("plateHover")};`,
    `@define-color plate_border ${c("plateBorder")};`,
    `@define-color dock ${c("dock")};`,
    `@define-color dock_ink ${c("dockInk")};`,
    `@define-color ink ${c("ink")};`,
    `@define-color ink_muted ${c("inkMuted")};`,
    `@define-color accent ${c("alt")};`,
    `@define-color accent_ink ${c("altInk")};`,
    `@define-color warning ${c("warn")};`,
    `@define-color warning_ink ${c("warnInk")};`,
    `@define-color critical ${c("critical")};`,
    `@define-color critical_ink ${c("criticalInk")};`,
    `@define-color focus ${c("focus")};`,
    "",
    "* {",
    `  font-family: "${typeFamily.ui}", "${typeFamily.mono}", sans-serif;`,
    "}",
    "",
  ].join("\n");
}

// Every colour MangoWC takes from the palette (its shadow and dimming are plain black).
const MANGO = [["focus_color", "accent"], ["root_color", "ground"], ["border_color", "frame"], ["drop_color", "ok", "55"],
  ["split_color", "accent"], ["maximized_screen_color", "ok"], ["urgent_color", "critical"],
  ["scratchpad_color", "info"], ["global_color", "magic"], ["overlay_color", "info"]];

export function mangoColorsConf(colors, scheme) {
  return [
    `# Generated by scripts/gen-themes.mjs (${scheme})`,
  ].concat(MANGO.map(([key, role, alpha]) => `${key}=0x${alpha ? rgbaHex(colors, role).slice(0, 6) + alpha : rgbaHex(colors, role)}`), [""]).join("\n");
}

export function hyprColorsLua(colors, scheme) {
  return [
    `-- Generated by scripts/gen-themes.mjs (${scheme})`,
    "return {",
    `    active_border = "rgba(${rgbaHex(colors, "focus")})",`,
    `    inactive_border = "rgba(${rgbaHex(colors, "frame")})",`,
    "}",
    "",
  ].join("\n");
}

// Sourced by the dotfiles' hyprlock.conf, which has the layout.
export function hyprlockColorsConf(colors, scheme) {
  return [`# Generated by scripts/gen-themes.mjs (${scheme})`]
    .concat("ground surface frame ink accent critical".split(" ").map((r) => `$${r} = rgba(${rgbaHex(colors, r)})`))
    .concat([""]).join("\n");
}

// foot's palettes, included by the dotfiles' foot.ini. Both are in both files: foot switches between
// them by signal, and the file only says which one it starts with. The ANSI colours are tokens.json's
// `terminal`; a theme file without it has no terminal palette to give.
export function footColorsIni(raw, scheme) {
  if (!raw.terminal) return null;
  return `# Generated by scripts/gen-themes.mjs (${scheme})\n[main]\ninitial-color-theme=${scheme}\n\n${footSection(raw, "dark")}\n\n${footSection(raw, "light")}\n`;
}

// Declarative registry of all external theme files managed by gen-themes.mjs, sync-theme.sh,
// and install.sh. Adding or renaming a synced target happens here once and is checked for
// shell parity by tests/model/theme-sync.test.mjs.
export const THEME_TARGETS = [
  {
    tool: "qt6ct",
    staticFiles: [
      { rel: "qt6ct.conf", render: (fam) => qt6ctConf(fam) },
      { rel: "qss/shellf.qss", render: () => qt6ctQss() },
    ],
    variant: (s) => `colors/shellf-${s}.conf`,
    symlink: null,
    render: (c, fam, s) => qt6ctScheme(c, s),
    extraDirs: [
      { subDir: "colors", match: /^shellf-.*\.conf$/ },
      { subDir: "qss", match: /^shellf\.qss$/ },
    ],
  },
  {
    tool: "rofi",
    staticFiles: [],
    variant: (s) => `colors-${s}.rasi`,
    symlink: "colors.rasi",
    render: (c, fam, s) => rofiColorsRasi(c, fam, s),
    extraDirs: [{ subDir: "", match: /^colors(-.*)?\.rasi$/ }],
  },
  {
    tool: "waybar",
    staticFiles: [],
    variant: (s) => `colors-${s}.css`,
    symlink: "colors.css",
    render: (c, fam, s) => waybarColorsCss(c, fam, s),
    extraDirs: [{ subDir: "", match: /^colors(-.*)?\.css$/ }],
  },
  {
    tool: "mango",
    staticFiles: [],
    variant: (s) => `colors-${s}.conf`,
    symlink: "colors.conf",
    render: (c, fam, s) => mangoColorsConf(c, s),
    extraDirs: [{ subDir: "", match: /^colors(-.*)?\.conf$/ }],
  },
  {
    tool: "hypr",
    staticFiles: [],
    variant: (s) => `colors-${s}.lua`,
    symlink: "colors.lua",
    render: (c, fam, s) => hyprColorsLua(c, s),
    extraDirs: [{ subDir: "", match: /^colors(-.*)?\.lua$/ }],
  },
  {
    tool: "hypr",
    staticFiles: [],
    variant: (s) => `hyprlock-colors-${s}.conf`,
    symlink: "hyprlock-colors.conf",
    render: (c, fam, s) => hyprlockColorsConf(c, s),
    extraDirs: [{ subDir: "", match: /^hyprlock-colors(-.*)?\.conf$/ }],
  },
  {
    tool: "foot",
    staticFiles: [],
    variant: (s) => `colors-${s}.ini`,
    symlink: "colors.ini",
    render: (c, fam, s, raw) => footColorsIni(raw, s),
    extraDirs: [{ subDir: "", match: /^colors(-.*)?\.ini$/ }],
  },
];

export function managedThemeFiles() {
  const regenWhitelist = [];
  const symlinkTargets = [];
  for (let i = 0; i < THEME_TARGETS.length; i++) {
    const t = THEME_TARGETS[i];
    for (let j = 0; j < t.staticFiles.length; j++) {
      regenWhitelist.push(`${t.tool}/${t.staticFiles[j].rel}`);
    }
    for (let k = 0; k < SCHEMES.length; k++) {
      regenWhitelist.push(`${t.tool}/${t.variant(SCHEMES[k])}`);
    }
    if (t.symlink) {
      const choices = [];
      for (let k = 0; k < SCHEMES.length; k++) choices.push(t.variant(SCHEMES[k]));
      symlinkTargets.push({ rel: `.config/${t.tool}/${t.symlink}`, choices });
    }
  }
  const variantHomePaths = regenWhitelist.map((rel) => `.config/${rel}`);
  return { regenWhitelist, variantHomePaths, symlinkTargets };
}

// Every stow-relative theme file (for scripts/gen-themes.mjs and static checks).
export function renderAll(raw) {
  const norm = normalizeTheme(raw);
  const out = new Map();
  const fam = norm.family;
  const def = norm.schemes[DEFAULT_SCHEME];
  for (let i = 0; i < THEME_TARGETS.length; i++) {
    const t = THEME_TARGETS[i];
    const prefix = `${t.tool}/.config/${t.tool}`;
    for (let j = 0; j < t.staticFiles.length; j++) {
      const sf = t.staticFiles[j];
      out.set(`${prefix}/${sf.rel}`, sf.render(fam));
    }
    for (let k = 0; k < SCHEMES.length; k++) {
      const s = SCHEMES[k];
      out.set(`${prefix}/${t.variant(s)}`, t.render(norm.schemes[s], fam, s, raw));
    }
    if (t.symlink) {
      out.set(`${prefix}/${t.symlink}`, t.render(def, fam, DEFAULT_SCHEME, raw));
    }
  }
  return out;
}

// ---- colours inside files that are otherwise written by hand, or that don't switch with the
// scheme: Neovim's fallback, hyprlock's defaults, rofi's dots. gen-themes.mjs
// writes them into the stow tree: `text` goes between the `begin` and `end` lines, or is the file.
const ANSI = ["black", "red", "green", "yellow", "blue", "magenta", "cyan", "white"];

// tokens.json `terminal.<scheme>`: a role or a hex per ANSI colour; a bright one that isn't given
// is the normal one with its lightness moved by `bright`, at the same hue.
export function ansiColors(raw, scheme) {
  const c = raw.schemes[scheme].color, t = raw.terminal[scheme];
  const hex = (v) => cssHex({ v: c[v] ?? v }, "v").slice(1, 7).toLowerCase();
  const brighter = (h) => shiftLightness(`#${h}`, t.bright).slice(1).toLowerCase();
  const regular = ANSI.map((n) => hex(t[n]));
  const bright = ANSI.map((n, i) => { const k = `bright${n[0].toUpperCase()}${n.slice(1)}`; return t[k] ? hex(t[k]) : brighter(regular[i]); });
  return { regular, bright };
}

function footSection(raw, scheme) {
  const c = (role) => cssHex(raw.schemes[scheme].color, role).slice(1, 7).toLowerCase();
  const a = ansiColors(raw, scheme);
  return [`[colors-${scheme}]`, `background=${c("ground")}`, `foreground=${c("ink")}`, `cursor=${c(scheme === "dark" ? "well" : "wellInk")} ${c("accent")}`,
    `selection-background=${c(scheme === "dark" ? "line" : "well")}`, `selection-foreground=${c("wellInk")}`, `urls=${c("info")}`]
    .concat(a.regular.map((h, i) => `regular${i}=${h}`), a.bright.map((h, i) => `bright${i}=${h}`)).join("\n");
}

export function renderSources(raw) {
  const roles = (scheme) => Object.entries(raw.schemes[scheme].color).filter(([, v]) => parseColor(v) && !/^transparent$/i.test(v));
  const dark = raw.schemes.dark.color;
  const dots = (scheme) => `<svg xmlns="http://www.w3.org/2000/svg" width="540" height="48"><defs><pattern id="d" width="4" height="4" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="0.85" fill="${raw.schemes[scheme].color.ink}" fill-opacity="${raw.opacity.dither}"/></pattern></defs><rect width="100%" height="100%" fill="url(#d)"/></svg>\n`;
  return [
    { rel: "rofi/.config/rofi/dots-dark.svg", text: dots("dark") },
    { rel: "rofi/.config/rofi/dots-light.svg", text: dots("light") },
    { rel: "nvim/.config/nvim/init.lua", begin: "-- BEGIN shellf colours (sync-themes.sh)", end: "-- END shellf colours",
      text: `local FALLBACK_SCHEMES = {\n${SCHEMES.map((s) => `  ${s} = {\n${roles(s).map(([k, v]) => `    ${k} = "${v}",`).join("\n")}\n  },`).join("\n")}\n}` },
    { rel: "hypr/.config/hypr/hyprlock.conf", begin: "# BEGIN shellf colours (sync-themes.sh)", end: "# END shellf colours",
      text: hyprlockColorsConf(dark, "dark").trim().split("\n").slice(1).join("\n") },
  ];
}

// The $XDG_CONFIG_HOME-relative files regenerated at runtime by ThemeModel + sync-theme.sh.
export function renderUserConfig(raw) {
  const norm = normalizeTheme(raw);
  const fam = norm.family;
  const entries = [];
  for (let i = 0; i < THEME_TARGETS.length; i++) {
    const t = THEME_TARGETS[i];
    for (let j = 0; j < t.staticFiles.length; j++) {
      const sf = t.staticFiles[j];
      entries.push({ rel: `${t.tool}/${sf.rel}`, content: sf.render(fam) });
    }
  }
  for (let k = 0; k < SCHEMES.length; k++) {
    const s = SCHEMES[k];
    const c = norm.schemes[s];
    for (let i = 0; i < THEME_TARGETS.length; i++) {
      const t = THEME_TARGETS[i];
      const content = t.render(c, fam, s, raw);
      if (content !== null) entries.push({ rel: `${t.tool}/${t.variant(s)}`, content });
    }
  }
  return entries;
}

export function serializeBundle(raw) {
  try {
    const entries = renderUserConfig(raw);
    const parts = [];
    for (let i = 0; i < entries.length; i++) {
      parts.push(`<<<SHELLF_FILE ${entries[i].rel}>>>\n${entries[i].content}<<<SHELLF_END>>>\n`);
    }
    return { ok: true, bundle: parts.join("") };
  } catch (e) {
    return { ok: false, error: e && e.message ? e.message : String(e) };
  }
}

// Persisted light/dark choice ($XDG_STATE_HOME/shellf/theme.json).
export function parseThemeState(text) {
  try {
    const obj = JSON.parse(String(text ?? ""));
    return obj && (obj.scheme === "light" || obj.scheme === "dark") ? obj.scheme : "";
  } catch (e) {
    return "";
  }
}

export function themeStateText(scheme) {
  return JSON.stringify({ scheme }) + "\n";
}
