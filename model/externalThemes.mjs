// Pure: renders external tool theme files (qt6ct, swaylock, swaync, fuzzel) from
// a skin-agnostic external-theme.json (or brut's tokens.json). Shared by
// scripts/gen-themes.mjs and ThemeModel.qml at runtime (no Qt.*, no Node built-ins,
// no object spread, no imports from skins/).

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

// Normalize either a skin-agnostic external-theme.json or brut's tokens.json into the
// internal color/font/metrics structure used by the renderers below.
function normalizeSchemeColors(rawColors, scheme) {
  if (!isObj(rawColors)) throw new Error(`schemes.${scheme}: missing color map`);
  const pick = (...keys) => {
    for (let i = 0; i < keys.length; i++) {
      const v = rawColors[keys[i]];
      if (v !== undefined) return v;
    }
    return undefined;
  };
  const bar = pick("bar", "bg");
  const plate = pick("plate", "surface", "bar", "bg");
  const ink = pick("ink", "fg", "text");
  const inkMuted = pick("inkMuted", "fgMuted", "textMuted", "ink", "fg", "text");
  const plateBorder = pick("plateBorder", "border", "divider");
  const divider = pick("divider", "border", "plateBorder");
  const notice = pick("notice", "accent");
  const noticeInk = pick("noticeInk", "accentFg", "accentText", "ink", "fg", "text");
  const warning = pick("warning");
  const warningInk = pick("warningInk", "warningFg", "warningText", "ink", "fg", "text");
  const critical = pick("critical");
  const criticalInk = pick("criticalInk", "criticalFg", "criticalText", "noticeInk", "accentFg", "ink", "fg", "text");
  const panel = pick("panel", "surface", "plate", "bar", "bg");
  const panelInk = pick("panelInk", "fg", "text", "ink");
  const panelSub = pick("panelSub", "fgMuted", "textMuted", "inkMuted");
  const out = {
    bar,
    barBorder: pick("barBorder", "border", "plateBorder"),
    plate,
    plateHover: pick("plateHover", "surfaceHover", "plate", "surface"),
    plateRecess: pick("plateRecess", "surfaceRecess", "bg", "bar"),
    plateBorder,
    divider,
    edgeLine: pick("edgeLine", "border", "plateBorder"),
    controlTrack: pick("controlTrack", "surfaceRecess", "divider", "border"),
    ink,
    inkBody: pick("inkBody", "textBody", "fg", "text", "ink"),
    inkMuted,
    inkGhost: pick("inkGhost", "textGhost", "fgMuted", "textMuted", "inkMuted"),
    clock: pick("clock", "tooltipBg", "panel", "plate", "surface"),
    clockInk: pick("clockInk", "tooltipFg", "panelInk", "ink", "fg", "text"),
    panel,
    panelInk,
    panelSub,
    panelItem: pick("panelItem", "surface", "plate"),
    panelItemBorder: pick("panelItemBorder", "border", "plateBorder"),
    lockGround: pick("lockGround", "bg", "bar"),
    notice,
    noticeInk,
    warning,
    warningInk,
    critical,
    criticalInk,
    focus: pick("focus", "accent", "notice"),
    shadow: pick("shadow", "barBorder", "border", "plateBorder"),
  };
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
  const m = isObj(raw.metrics) ? raw.metrics : {};
  const metrics = {
    iconSize: typeof m.iconSize === "number" ? m.iconSize : (raw.space && raw.space.card && typeof raw.space.card.icon === "number" ? raw.space.card.icon : 22),
    radius: typeof m.radius === "number" ? m.radius : (raw.radius && typeof raw.radius.plate === "number" ? raw.radius.plate : 2),
    summarySize: typeof m.summarySize === "number" ? m.summarySize : (raw.type && raw.type.size && typeof raw.type.size.cardSummary === "number" ? raw.type.size.cardSummary : 12),
    bodySize: typeof m.bodySize === "number" ? m.bodySize : (raw.type && raw.type.size && typeof raw.type.size.cardBody === "number" ? raw.type.size.cardBody : 11),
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

// swaylock order: rrggbb or rrggbbaa (no leading #)
function swaylockRgba(colors, role) {
  const c = mustColor(colors, role);
  return c.a === 255
    ? `${hex2(c.r)}${hex2(c.g)}${hex2(c.b)}`
    : `${hex2(c.r)}${hex2(c.g)}${hex2(c.b)}${hex2(c.a)}`;
}

// fuzzel order: always rrggbbaa (no leading #)
function fuzzelRgba(colors, role) {
  const c = mustColor(colors, role);
  return `${hex2(c.r)}${hex2(c.g)}${hex2(c.b)}${hex2(c.a)}`;
}

// CSS hex order: #RRGGBB or #RRGGBBAA
function cssHex(colors, role) {
  const c = mustColor(colors, role);
  return (c.a === 255
    ? `#${hex2(c.r)}${hex2(c.g)}${hex2(c.b)}`
    : `#${hex2(c.r)}${hex2(c.g)}${hex2(c.b)}${hex2(c.a)}`).toUpperCase();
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
    q("noticeInk"),    // 7  BrightText
    q("ink"),          // 8  ButtonText
    q("plate"),        // 9  Base
    q("bar"),          // 10 Window
    q("shadow"),       // 11 Shadow
    q("notice"),       // 12 Highlight
    q("noticeInk"),    // 13 HighlightedText
    q("notice"),       // 14 Link
    q("warning"),      // 15 LinkVisited
    q("plateRecess"),  // 16 AlternateBase
    q("bar"),          // 17 NoRole
    q("clock"),        // 18 ToolTipBase
    q("clockInk"),     // 19 ToolTipText
    q("inkMuted"),     // 20 PlaceholderText
    q("notice"),       // 21 Accent
  ];
  const disabled = [
    q("inkMuted"),     // 0  WindowText
    q("plateRecess"),  // 1  Button
    q("plateHover"),   // 2  Light
    q("plateRecess"),  // 3  Midlight
    q("divider"),      // 4  Dark
    q("divider"),      // 5  Mid
    q("inkMuted"),     // 6  Text
    q("noticeInk"),    // 7  BrightText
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
    `# Generated by scripts/gen-themes.mjs from skins/brut/tokens.json (${scheme})`,
    "[ColorScheme]",
    `active_colors=${active.join(", ")}`,
    `disabled_colors=${disabled.join(", ")}`,
    `inactive_colors=${inactive.join(", ")}`,
    "",
  ].join("\n");
}

export function qt6ctQss(focusHex) {
  return [
    "/* Generated by scripts/gen-themes.mjs from skins/brut/tokens.json */",
    "QPushButton, QToolButton, QLineEdit, QPlainTextEdit, QTextEdit, QComboBox, QSpinBox, QMenu, QTabBar::tab, QToolTip, QScrollBar::handle {",
    "    border-radius: 0px;",
    "}",
    "QLineEdit, QPlainTextEdit, QTextEdit {",
    "    border: 1px solid palette(dark);",
    "}",
    "QLineEdit:focus, QPlainTextEdit:focus, QTextEdit:focus, QPushButton:focus {",
    `    border: 2px solid ${focusHex};`,
    "}",
    "QMenu {",
    "    border: 1px solid palette(dark);",
    "}",
    "QToolTip {",
    "    background: palette(tool-tip-base);",
    "    color: palette(tool-tip-text);",
    "    border: 1px solid palette(dark);",
    "}",
    "QScrollBar:vertical {",
    "    width: 10px;",
    "    background: palette(window);",
    "}",
    "QScrollBar:horizontal {",
    "    height: 10px;",
    "    background: palette(window);",
    "}",
    "QScrollBar::handle {",
    "    background: palette(mid);",
    "}",
    "QScrollBar::handle:hover {",
    "    background: palette(highlight);",
    "}",
    "QScrollBar::add-line, QScrollBar::sub-line {",
    "    width: 0px;",
    "    height: 0px;",
    "}",
    "",
  ].join("\n");
}

export function qt6ctConf(typeFamily) {
  return [
    "# Generated by scripts/gen-themes.mjs from skins/brut/tokens.json",
    "[Appearance]",
    `color_scheme_path=~/.config/qt6ct/colors/shellf-${DEFAULT_SCHEME}.conf`,
    "custom_palette=true",
    "icon_theme=Adwaita",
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

export function swaylockConfig(colors, typeFamily, scheme) {
  const s = (role) => swaylockRgba(colors, role);
  return [
    `# Generated by scripts/gen-themes.mjs from skins/brut/tokens.json (${scheme})`,
    "ignore-empty-password",
    "show-failed-attempts",
    "indicator-caps-lock",
    "indicator-idle-visible",
    "indicator-radius=96",
    "indicator-thickness=10",
    "scaling=fill",
    `font=${typeFamily.ui}`,
    "font-size=16",
    `color=${s("lockGround")}`,
    `inside-color=${s("plate")}`,
    `inside-clear-color=${s("plateRecess")}`,
    `inside-caps-lock-color=${s("plateRecess")}`,
    `inside-ver-color=${s("notice")}`,
    `inside-wrong-color=${s("critical")}`,
    `ring-color=${s("plateBorder")}`,
    `ring-clear-color=${s("warning")}`,
    `ring-caps-lock-color=${s("warning")}`,
    `ring-ver-color=${s("barBorder")}`,
    `ring-wrong-color=${s("edgeLine")}`,
    `line-color=${s("barBorder")}`,
    `line-clear-color=${s("barBorder")}`,
    `line-caps-lock-color=${s("barBorder")}`,
    `line-ver-color=${s("barBorder")}`,
    `line-wrong-color=${s("barBorder")}`,
    `key-hl-color=${s("notice")}`,
    `bs-hl-color=${s("warning")}`,
    `caps-lock-key-hl-color=${s("warning")}`,
    `caps-lock-bs-hl-color=${s("critical")}`,
    `separator-color=${s("barBorder")}`,
    `text-color=${s("ink")}`,
    `text-clear-color=${s("ink")}`,
    `text-caps-lock-color=${s("ink")}`,
    `text-ver-color=${s("noticeInk")}`,
    `text-wrong-color=${s("criticalInk")}`,
    `layout-bg-color=${s("plate")}`,
    `layout-border-color=${s("plateBorder")}`,
    `layout-text-color=${s("ink")}`,
    "",
  ].join("\n");
}

export function swayncColorsCss(colors, meta, scheme) {
  const c = (role) => cssHex(colors, role);
  const typeFamily = meta.family || (meta.type && meta.type.family);
  const metrics = meta.metrics || {
    iconSize: meta.space.card.icon,
    radius: meta.radius.plate,
    summarySize: meta.type.size.cardSummary,
    bodySize: meta.type.size.cardBody,
  };
  return [
    `/* Generated by scripts/gen-themes.mjs from skins/brut/tokens.json (${scheme}) */`,
    `@define-color bg ${c("bar")};`,
    `@define-color panel ${c("panel")};`,
    `@define-color panel_ink ${c("panelInk")};`,
    `@define-color panel_sub ${c("panelSub")};`,
    `@define-color panel_item ${c("panelItem")};`,
    `@define-color panel_item_border ${c("panelItemBorder")};`,
    `@define-color surface ${c("plate")};`,
    `@define-color surface_hover ${c("plateHover")};`,
    `@define-color surface_recess ${c("plateRecess")};`,
    `@define-color border ${c("plateBorder")};`,
    `@define-color divider ${c("divider")};`,
    `@define-color edge_line ${c("edgeLine")};`,
    `@define-color control_track ${c("controlTrack")};`,
    `@define-color text ${c("ink")};`,
    `@define-color text_body ${c("inkBody")};`,
    `@define-color text_muted ${c("inkMuted")};`,
    `@define-color accent ${c("notice")};`,
    `@define-color accent_text ${c("noticeInk")};`,
    `@define-color warning ${c("warning")};`,
    `@define-color warning_text ${c("warningInk")};`,
    `@define-color critical ${c("critical")};`,
    `@define-color critical_text ${c("criticalInk")};`,
    `@define-color focus ${c("focus")};`,
    "",
    ":root {",
    `  --notification-icon-size: ${metrics.iconSize}px;`,
    "  --notification-app-icon-size: 14px;",
    "  --notification-group-icon-size: 20px;",
    `  --border-radius: ${metrics.radius}px;`,
    `  --font-size-summary: ${metrics.summarySize}px;`,
    `  --font-size-body: ${metrics.bodySize}px;`,
    "}",
    "",
    "* {",
    `  font-family: "${typeFamily.ui}", sans-serif;`,
    "}",
    "",
    ".time,",
    ".widget-title > button,",
    ".widget-dnd > label,",
    ".notification-action > button,",
    ".control-center-list-placeholder {",
    `  font-family: "${typeFamily.mono}", monospace;`,
    "}",
    "",
  ].join("\n");
}

export function fuzzelIni(colors, typeFamily, scheme) {
  const f = (role) => fuzzelRgba(colors, role);
  return [
    `# Generated by scripts/gen-themes.mjs from skins/brut/tokens.json (${scheme})`,
    "[main]",
    `font=${typeFamily.ui}:size=12`,
    "icon-theme=Adwaita",
    'prompt="> "',
    "width=42",
    "lines=10",
    "horizontal-pad=14",
    "vertical-pad=10",
    "inner-pad=6",
    "layer=overlay",
    "",
    "[border]",
    "width=2",
    "radius=0",
    "",
    "[colors]",
    `background=${f("panel")}`,
    `text=${f("panelInk")}`,
    `prompt=${f("panelSub")}`,
    `placeholder=${f("panelSub")}`,
    `input=${f("panelInk")}`,
    `match=${f("warning")}`,
    `selection=${f("notice")}`,
    `selection-text=${f("noticeInk")}`,
    `selection-match=${f("warning")}`,
    `counter=${f("panelSub")}`,
    `border=${f("plateBorder")}`,
    "",
  ].join("\n");
}

// All 13 session/config/-relative files (for scripts/gen-themes.mjs and static checks).
export function renderAll(raw) {
  const norm = normalizeTheme(raw);
  const out = new Map();
  const fam = norm.family;
  const def = norm.schemes[DEFAULT_SCHEME];
  out.set("qt6ct/.config/qt6ct/qt6ct.conf", qt6ctConf(fam));
  out.set("qt6ct/.config/qt6ct/qss/shellf.qss", qt6ctQss(cssHex(def, "focus")));

  for (const s of SCHEMES) {
    const c = norm.schemes[s];
    out.set(`qt6ct/.config/qt6ct/colors/shellf-${s}.conf`, qt6ctScheme(c, s));
    out.set(`swaylock/.config/swaylock/config-${s}`, swaylockConfig(c, fam, s));
    out.set(`swaync/.config/swaync/colors-${s}.css`, swayncColorsCss(c, norm, s));
    out.set(`fuzzel/.config/fuzzel/fuzzel-${s}.ini`, fuzzelIni(c, fam, s));
  }

  out.set("swaylock/.config/swaylock/config", swaylockConfig(def, fam, DEFAULT_SCHEME));
  out.set("swaync/.config/swaync/colors.css", swayncColorsCss(def, norm, DEFAULT_SCHEME));
  out.set("fuzzel/.config/fuzzel/fuzzel.ini", fuzzelIni(def, fam, DEFAULT_SCHEME));
  return out;
}

// The 10 $XDG_CONFIG_HOME-relative files regenerated at runtime by ThemeModel + sync-theme.sh.
export function renderUserConfig(raw) {
  const norm = normalizeTheme(raw);
  const fam = norm.family;
  const def = norm.schemes[DEFAULT_SCHEME];
  const entries = [
    { rel: "qt6ct/qt6ct.conf", content: qt6ctConf(fam) },
    { rel: "qt6ct/qss/shellf.qss", content: qt6ctQss(cssHex(def, "focus")) },
  ];
  for (const s of SCHEMES) {
    const c = norm.schemes[s];
    entries.push({ rel: `qt6ct/colors/shellf-${s}.conf`, content: qt6ctScheme(c, s) });
    entries.push({ rel: `swaylock/config-${s}`, content: swaylockConfig(c, fam, s) });
    entries.push({ rel: `swaync/colors-${s}.css`, content: swayncColorsCss(c, norm, s) });
    entries.push({ rel: `fuzzel/fuzzel-${s}.ini`, content: fuzzelIni(c, fam, s) });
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
