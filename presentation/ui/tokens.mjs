// shellf's tokens (presentation/ui/tokens.json), pure: checked, resolved for one scheme,
// 5x5 workspace glyphs parsed, and fill/pattern specs resolved. No Qt; TokenLoader.qml reads
// the file (falling back to DEFAULT_TOKENS if broken) and the Tokens singleton serves the result.

export const SCHEMES = ["light", "dark"];
export const DEFAULT_SCHEME = "light";
export const GROUPS = [
  "type", "radius", "border", "space", "bar", "edge", "fill", "shadow", "motion",
  "glyphs", "codes", "icon", "pattern", "decor", "panels", "panelKind", "powerButtons",
];
export const PATTERN_KINDS = ["none", "dots", "stripes", "checker", "dashed", "corners", "plusCorners"];
export const ROLES = [
  "bar", "barGround", "barBorder",
  "fill", "fillHover", "fillRecess", "fillBorder", "divider",
  "altFill", "altFillInk", "altFillMuted", "altFillBorder",
  "invertedFill", "invertedFillHover", "invertedFillRecess", "invertedInk", "invertedInkMuted", "invertedDivider",
  "ink", "inkBody", "inkMuted", "inkGhost",
  "accent", "accentInk", "secondaryAccent", "secondaryAccentInk",
  "notice", "noticeInk", "warning", "warningInk", "critical", "criticalInk", "criticalBorder",
  "error", "errorInk", "muted", "mutedInk", "mutedBorder",
  "rowWarning", "rowCritical", "rowMuted", "rowMutedEdge", "rowError", "rowUnavailable", "rowUnavailableInk",
  "encrypted", "encryptedEdge", "edgeLine", "levelFill",
  "panel", "panelInk", "panelSub", "panelItem", "panelItemBorder",
  "controlTrack", "controlFill", "controlMuted", "controlMarker",
  "deviceRow", "deviceBorder", "deviceActive", "deviceInk",
  "slotCurrent", "slotCurrentInk", "slotOccupied", "slotOccupiedInk", "slotBorder",
  "slotEmpty", "slotEmptyInk", "slotUrgent", "slotUrgentInk",
  "decorInk", "decorMark", "lockGround", "shadow", "transparent",
];

const COLOR = /^#([0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isNum = (v) => typeof v === "number" && Number.isFinite(v);

// "#RRGGBB" or "#AARRGGBB" (Qt's order) -> { r, g, b, a } in 0..255, or null.
export function parseColor(s) {
  if (typeof s !== "string" || !COLOR.test(s)) return null;
  const h = s.slice(1);
  const n = (i) => parseInt(h.slice(i, i + 2), 16);
  return h.length === 6 ? { r: n(0), g: n(2), b: n(4), a: 255 } : { a: n(0), r: n(2), g: n(4), b: n(6) };
}

// A 5x5 glyph: five rows of five characters, "#" on, "." off, joined by "/".
export function parseGlyph(s) {
  if (typeof s !== "string") return { ok: false, error: "not a string" };
  const rows = s.split("/");
  if (rows.length !== 5) return { ok: false, error: `${rows.length} rows, not 5` };
  const cells = [];
  for (let i = 0; i < 5; i++) {
    if (!/^[#.]{5}$/.test(rows[i])) return { ok: false, error: `row ${i + 1} "${rows[i]}" is not five of # and .` };
    for (const ch of rows[i]) cells.push(ch === "#");
  }
  return { ok: true, cells };
}

export function check(raw) {
  const p = [];
  if (!isObj(raw)) return ["tokens.json is not a JSON object"];
  if (raw.version !== 1) p.push("version must be 1");
  if (!isObj(raw.schemes)) p.push("schemes missing");
  for (const s of SCHEMES) {
    const c = raw.schemes && raw.schemes[s] && raw.schemes[s].color;
    if (!isObj(c)) { p.push(`schemes.${s}.color missing`); continue; }
    for (const r of ROLES) if (parseColor(c[r]) === null) p.push(`schemes.${s}.color.${r}: not a colour (${JSON.stringify(c[r])})`);
    for (const k of Object.keys(c)) if (!ROLES.includes(k)) p.push(`schemes.${s}.color.${k}: unknown role`);
  }
  for (const g of GROUPS) {
    if (g === "glyphs") { if (!Array.isArray(raw[g])) p.push("glyphs must be a list"); }
    else if (!isObj(raw[g])) p.push(`${g} missing or not an object`);
  }
  const fam = raw.type && raw.type.family;
  if (!isObj(fam) || !["ui", "mono", "display"].every((k) => typeof fam[k] === "string" && fam[k] !== "")) p.push("type.family needs ui, mono and display");
  if (!isObj(raw.type) || typeof raw.type.displayFile !== "string" || raw.type.displayFile === "") p.push("type.displayFile missing");
  if (isObj(raw.pattern)) {
    for (const [k, spec] of Object.entries(raw.pattern)) {
      if (!isObj(spec) || !PATTERN_KINDS.includes(spec.kind)) {
        p.push(`pattern.${k}: invalid kind`);
      } else if (spec.alpha !== undefined && (!isNum(spec.alpha) || spec.alpha < 0 || spec.alpha > 1)) {
        p.push(`pattern.${k}: alpha must be 0..1`);
      }
    }
  }
  if (isObj(raw.decor)) {
    const checkPatName = (where, val) => {
      if (typeof val !== "string" && !isObj(val)) p.push(`${where}: must be a pattern name or object`);
      else if (typeof val === "string" && isObj(raw.pattern) && !Object.prototype.hasOwnProperty.call(raw.pattern, val)) {
        p.push(`${where}: unknown pattern "${val}"`);
      }
    };
    for (const k of ["platePattern", "clockPattern", "workspacePattern", "dockPattern", "decorTilePattern", "lockBackdropPattern", "greeterBackdropPattern"]) {
      if (raw.decor[k] !== undefined) checkPatName(`decor.${k}`, raw.decor[k]);
    }
    if (raw.decor.decorText !== undefined && typeof raw.decor.decorText !== "string") p.push("decor.decorText must be a string");
    if (isObj(raw.decor.indicator)) {
      for (const [ik, iv] of Object.entries(raw.decor.indicator)) checkPatName(`decor.indicator.${ik}`, iv);
    }
  }
  if (isObj(raw.bar)) {
    for (const bk of ["expanded", "compact", "horizontal", "horizontalCompact", "panelWidth"]) {
      if (!isNum(raw.bar[bk]) || raw.bar[bk] <= 0) p.push(`bar.${bk}: must be positive number`);
    }
  }
  if (isObj(raw.panels)) {
    for (const [k, pal] of Object.entries(raw.panels)) {
      if (k === "about") continue;
      if (!isObj(pal)) { p.push(`panels.${k} not an object`); continue; }
      for (const [part, role] of Object.entries(pal)) {
        if (!ROLES.includes(role)) p.push(`panels.${k}.${part}: unknown role ${role}`);
      }
    }
  }
  if (isObj(raw.powerButtons)) {
    for (const [id, pair] of Object.entries(raw.powerButtons)) {
      if (!Array.isArray(pair) || pair.length !== 2 || !pair.every((r) => ROLES.includes(r)))
        p.push(`powerButtons.${id}: invalid role pair`);
    }
  }
  return p;
}

export function schemeFor(raw, wanted) {
  if (SCHEMES.includes(wanted) && raw && raw.schemes && raw.schemes[wanted]) return { scheme: wanted, note: "" };
  return { scheme: DEFAULT_SCHEME, note: `tokens has no scheme "${wanted}"; using ${DEFAULT_SCHEME}` };
}

export function resolve(raw, scheme) {
  const out = { scheme, color: Object.assign({}, raw.schemes[scheme].color) };
  for (const g of GROUPS) out[g] = raw[g];
  out.glyphCells = (raw.glyphs || []).map((g) => { const r = parseGlyph(g); return r.ok ? r.cells : null; });
  return out;
}

export function pick(v, compact) {
  return isObj(v) ? (compact ? v.compact : v.expanded) : v;
}

export function resolveFill(colors, fillSpec, fallbackRole = "fill") {
  if (!isObj(colors)) return "#00000000";
  const fb = colors[fallbackRole] ?? colors.fill ?? "#00000000";
  if (typeof fillSpec !== "string" || fillSpec === "" || fillSpec === "default") return fb;
  if (fillSpec === "alt") return colors.altFill ?? fb;
  if (fillSpec === "inverted") return colors.invertedFill ?? fb;
  if (parseColor(fillSpec) !== null) return fillSpec;
  if (Object.prototype.hasOwnProperty.call(colors, fillSpec)) return colors[fillSpec];
  return fb;
}

export function resolvePattern(patterns, patternSpec) {
  const none = { kind: "none" };
  if (isObj(patternSpec)) {
    return PATTERN_KINDS.includes(patternSpec.kind) ? patternSpec : none;
  }
  if (typeof patternSpec !== "string" || patternSpec === "" || patternSpec === "none") return none;
  if (isObj(patterns) && isObj(patterns[patternSpec]) && PATTERN_KINDS.includes(patterns[patternSpec].kind)) {
    return patterns[patternSpec];
  }
  return none;
}

export function glyphFor(cellsList, n) {
  const c = Array.isArray(cellsList) ? cellsList[n - 1] : null;
  return Array.isArray(c) && c.length === 25 ? c : null;
}

export function glyphNote(raw, n) {
  const g = raw && Array.isArray(raw.glyphs) ? raw.glyphs[n - 1] : undefined;
  if (g === undefined) return `no glyph for workspace ${n}; drawing its number`;
  const r = parseGlyph(g);
  return r.ok ? "" : `glyph for workspace ${n} is malformed (${r.error}); drawing its number`;
}

// Built-in fallback tokens used if presentation/ui/tokens.json is missing or invalid.
export const DEFAULT_TOKENS = {
  "version": 1,
  "schemes": {
    "light": {
      "color": {
        "bar": "#EAEAE7",
        "barGround": "#00000000",
        "barBorder": "#191715",
        "fill": "#F3F3F0",
        "fillHover": "#E5E5E0",
        "fillRecess": "#DEDED9",
        "fillBorder": "#191715",
        "divider": "#C6C5C0",
        "altFill": "#1F4BFF",
        "altFillInk": "#F3F3F0",
        "altFillMuted": "#B8F3F3F0",
        "altFillBorder": "#191715",
        "invertedFill": "#191715",
        "invertedFillHover": "#23201D",
        "invertedFillRecess": "#24211E",
        "invertedInk": "#F3F3F0",
        "invertedInkMuted": "#9E9890",
        "invertedDivider": "#35302B",
        "ink": "#191715",
        "inkBody": "#2A2724",
        "inkMuted": "#65605B",
        "inkGhost": "#9A958E",
        "accent": "#FF5A1F",
        "accentInk": "#191715",
        "secondaryAccent": "#1F4BFF",
        "secondaryAccentInk": "#F3F3F0",
        "notice": "#1F4BFF",
        "noticeInk": "#F3F3F0",
        "warning": "#FF5A1F",
        "warningInk": "#191715",
        "critical": "#CC0055",
        "criticalInk": "#FFFFFF",
        "criticalBorder": "#F3F3F0",
        "error": "#F3F3F0",
        "errorInk": "#CC0055",
        "muted": "#191715",
        "mutedInk": "#F3F3F0",
        "mutedBorder": "#8A847C",
        "rowWarning": "#FDECE4",
        "rowCritical": "#FCE6EE",
        "rowMuted": "#E5E5E0",
        "rowMutedEdge": "#8A847C",
        "rowError": "#FCE6EE",
        "rowUnavailable": "#EAEAE7",
        "rowUnavailableInk": "#65605B",
        "encrypted": "#E6ECFF",
        "encryptedEdge": "#1F4BFF",
        "edgeLine": "#191715",
        "levelFill": "#191715",
        "panel": "#F3F3F0",
        "panelInk": "#191715",
        "panelSub": "#65605B",
        "panelItem": "#F3F3F0",
        "panelItemBorder": "#C6C5C0",
        "controlTrack": "#DEDED9",
        "controlFill": "#1F4BFF",
        "controlMuted": "#C6C5C0",
        "controlMarker": "#191715",
        "deviceRow": "#EAEAE7",
        "deviceBorder": "#C6C5C0",
        "deviceActive": "#1F4BFF",
        "deviceInk": "#191715",
        "slotCurrent": "#191715",
        "slotCurrentInk": "#FF5A1F",
        "slotOccupied": "#F3F3F0",
        "slotOccupiedInk": "#191715",
        "slotBorder": "#191715",
        "slotEmpty": "#47191715",
        "slotEmptyInk": "#B8F3F3F0",
        "slotUrgent": "#CC0055",
        "slotUrgentInk": "#FFFFFF",
        "decorInk": "#65605B",
        "decorMark": "#9A958E",
        "lockGround": "#D4D4D0",
        "shadow": "#191715",
        "transparent": "#00000000"
      }
    },
    "dark": {
      "color": {
        "bar": "#12100E",
        "barGround": "#00000000",
        "barBorder": "#3D3833",
        "fill": "#1E1B19",
        "fillHover": "#272320",
        "fillRecess": "#161412",
        "fillBorder": "#3E3934",
        "divider": "#332F2B",
        "altFill": "#1F4BFF",
        "altFillInk": "#F3F3F0",
        "altFillMuted": "#B8F3F3F0",
        "altFillBorder": "#4A6EFF",
        "invertedFill": "#1B1816",
        "invertedFillHover": "#292522",
        "invertedFillRecess": "#151311",
        "invertedInk": "#F3F3F0",
        "invertedInkMuted": "#958F87",
        "invertedDivider": "#332E29",
        "ink": "#F3F3F0",
        "inkBody": "#D6D2CC",
        "inkMuted": "#9E9890",
        "inkGhost": "#6E6963",
        "accent": "#FF5A1F",
        "accentInk": "#191715",
        "secondaryAccent": "#1F4BFF",
        "secondaryAccentInk": "#F3F3F0",
        "notice": "#1F4BFF",
        "noticeInk": "#F3F3F0",
        "warning": "#FF5A1F",
        "warningInk": "#191715",
        "critical": "#FF1E7A",
        "criticalInk": "#FFFFFF",
        "criticalBorder": "#F3F3F0",
        "error": "#F3F3F0",
        "errorInk": "#FF1E7A",
        "muted": "#191715",
        "mutedInk": "#F3F3F0",
        "mutedBorder": "#8A847C",
        "rowWarning": "#291E18",
        "rowCritical": "#2E1621",
        "rowMuted": "#24211E",
        "rowMutedEdge": "#7D7871",
        "rowError": "#2D1520",
        "rowUnavailable": "#201E1B",
        "rowUnavailableInk": "#9E9890",
        "encrypted": "#192240",
        "encryptedEdge": "#1F4BFF",
        "edgeLine": "#191715",
        "levelFill": "#F3F3F0",
        "panel": "#1E1B19",
        "panelInk": "#F3F3F0",
        "panelSub": "#A39D95",
        "panelItem": "#25221F",
        "panelItemBorder": "#3E3934",
        "controlTrack": "#24211E",
        "controlFill": "#1F4BFF",
        "controlMuted": "#3A3632",
        "controlMarker": "#F3F3F0",
        "deviceRow": "#24211E",
        "deviceBorder": "#3B3632",
        "deviceActive": "#1F4BFF",
        "deviceInk": "#F3F3F0",
        "slotCurrent": "#191715",
        "slotCurrentInk": "#FF5A1F",
        "slotOccupied": "#F3F3F0",
        "slotOccupiedInk": "#191715",
        "slotBorder": "#191715",
        "slotEmpty": "#47191715",
        "slotEmptyInk": "#B8F3F3F0",
        "slotUrgent": "#FF1E7A",
        "slotUrgentInk": "#F3F3F0",
        "decorInk": "#9E9890",
        "decorMark": "#6E6963",
        "lockGround": "#100F0E",
        "shadow": "#191715",
        "transparent": "#00000000"
      }
    }
  },
  "type": {
    "family": {
      "ui": "IBM Plex Sans Condensed",
      "mono": "IBM Plex Mono",
      "display": "Germania One"
    },
    "displayFile": "fonts/GermaniaOne-Regular.ttf",
    "features": {
      "tnum": 1
    },
    "weight": {
      "regular": 400,
      "medium": 500,
      "semibold": 600,
      "bold": 700
    },
    "size": {
      "rail": 8,
      "clockTime": 31,
      "clockStacked": 22,
      "clockDate": 10,
      "rowValue": 14,
      "rowValueCompact": 12,
      "rowState": 10,
      "rowTag": 10,
      "word": 12,
      "count": 14,
      "storage": 10,
      "slotMark": 10,
      "panelTitle": 19,
      "code": 10,
      "panelBody": 12,
      "panelSub": 10,
      "calDay": 12,
      "button": 10,
      "lockTime": 120,
      "lockDate": 16,
      "dialogTitle": 22,
      "query": 18,
      "cardSummary": 13,
      "cardBody": 12,
      "cardApp": 10
    },
    "letterSpacing": {
      "rail": 1.3,
      "clockTime": -0.6,
      "clockDate": 0.4,
      "rowValue": -0.1
    },
    "lineHeight": {
      "clockTime": 0.92,
      "clockStacked": 0.94
    }
  },
  "radius": {
    "plate": 6,
    "small": 4
  },
  "border": {
    "plate": 1.5,
    "slot": 1.5,
    "row": 1,
    "divider": 1,
    "bar": 2,
    "tag": 1
  },
  "space": {
    "barPad": {
      "expanded": 4,
      "compact": 3
    },
    "clock": {
      "padTop": {
        "expanded": 6,
        "compact": 5
      },
      "padX": {
        "expanded": 6,
        "compact": 3
      },
      "padBottom": {
        "expanded": 6,
        "compact": 4
      },
      "dateGap": {
        "expanded": 5,
        "compact": 3
      },
      "datePad": {
        "expanded": 3,
        "compact": 2
      },
      "horizontalGap": 8,
      "horizontalPadX": {
        "expanded": 10,
        "compact": 8
      }
    },
    "workspace": {
      "pad": {
        "expanded": 5,
        "compact": 3
      },
      "gap": {
        "expanded": 3,
        "compact": 2
      },
      "columns": {
        "expanded": 3,
        "compact": 2
      },
      "compactMax": 4,
      "slotHeight": {
        "expanded": 24,
        "compact": 20
      },
      "horizontalSlotWidth": {
        "expanded": 26,
        "compact": 22
      },
      "glyph": 12,
      "panelColumns": 3,
      "panelGap": 6,
      "panelTileHeight": 64,
      "panelGlyph": 22,
      "panelPad": 5
    },
    "storage": {
      "pad": {
        "expanded": 4,
        "compact": 3
      },
      "gap": {
        "expanded": 3,
        "compact": 2
      },
      "rowHeight": {
        "expanded": 20,
        "compact": 19
      },
      "padX": {
        "expanded": 5,
        "compact": 3
      },
      "horizontalPadX": 6,
      "encPad": {
        "expanded": 10,
        "compact": 7
      },
      "icon": 11,
      "iconGap": 4
    },
    "taskbar": {
      "pad": 4,
      "gap": 3,
      "columns": {
        "expanded": 2,
        "compact": 1
      },
      "preview": {
        "expanded": 4,
        "compact": 2
      },
      "cell": {
        "expanded": 36,
        "compact": 34
      },
      "horizontalCell": {
        "expanded": 28,
        "compact": 22
      },
      "icon": {
        "expanded": 18,
        "compact": 16
      },
      "indicator": 3,
      "dimOpacity": 0.45,
      "panelGap": 6,
      "cardWidth": 220,
      "scrollStep": 120,
      "thumbHeight": 108,
      "thumbIcon": 32,
      "cardFoot": 26,
      "cardIcon": 14,
      "cardPadX": 6,
      "closeBox": 22,
      "closeIcon": 10
    },
    "tray": {
      "pad": 5,
      "gap": 3,
      "preview": {
        "expanded": 3,
        "compact": 1
      },
      "cell": 16,
      "icon": 13,
      "panelColumns": 7,
      "panelCell": 28,
      "panelIcon": 20,
      "panelGap": 6
    },
    "notifications": {
      "height": 28,
      "padLeft": 11,
      "padRight": 5,
      "horizontalPadX": 8,
      "icon": 12,
      "iconGap": 4,
      "countPadX": 5,
      "countPadY": 1
    },
    "plateSmall": {
      "height": 26,
      "padX": 6
    },
    "row": {
      "height": {
        "expanded": 28,
        "compact": 42
      },
      "horizontalWidth": {
        "expanded": 84,
        "compact": 64
      },
      "padLeft": {
        "expanded": 10,
        "compact": 7
      },
      "padRight": {
        "expanded": 6,
        "compact": 2
      },
      "gap": 2,
      "icon": 14,
      "tagPadX": 4,
      "tagPadY": 1,
      "signalSteps": 4,
      "signalMargin": 5,
      "dot": 5,
      "dotGap": 3,
      "horizontalPadX": {
        "expanded": 12,
        "compact": 7
      },
      "horizontalGap": 6
    },
    "power": {
      "height": 26,
      "horizontalWidth": {
        "expanded": 36,
        "compact": 28
      },
      "gapTop": 3,
      "gap": 3,
      "icon": 14
    },
    "panel": {
      "pad": 8,
      "rowSpacing": 6,
      "buttonSpacing": 4,
      "buttonHeight": 24,
      "buttonPadX": 8,
      "listRow": 28,
      "listPadX": 8,
      "marker": 2,
      "focusRing": 2,
      "titleGap": 2,
      "calRow": 22,
      "lineGap": 2,
      "cardPadLeft": 12,
      "cardPadY": 6,
      "disabledOpacity": 0.55,
      "bodyLines": 3
    },
    "dialog": {
      "width": 360,
      "pad": 14,
      "gap": 8,
      "fieldHeight": 34,
      "buttonHeight": 28,
      "buttonPadX": 14,
      "fieldPadX": 10
    },
    "lock": {
      "plateWidth": 420,
      "gap": 14,
      "pad": 18,
      "capsPadX": 6
    },
    "card": {
      "width": 340,
      "pad": 10,
      "gap": 4,
      "marginTop": 8,
      "marginSide": 8,
      "icon": 32,
      "close": 18,
      "actionHeight": 22,
      "actionPadX": 8
    },
    "rail": {
      "pad": 6,
      "padX": 2,
      "minLength": 60,
      "gap": 6,
      "rotation": -90
    },
    "strip": {
      "height": 15,
      "horizontalWidth": 16,
      "padX": 5,
      "gap": 4,
      "barW": 2,
      "barGap": 2,
      "barH": 7
    }
  },
  "panels": {
    "default": {
      "bg": "panel",
      "ink": "panelInk",
      "sub": "panelSub",
      "item": "panelItem",
      "itemBorder": "panelItemBorder",
      "itemInk": "panelInk",
      "current": "notice",
      "currentInk": "noticeInk",
      "focus": "accent",
      "border": "panel"
    },
    "dock": {
      "bg": "fill",
      "ink": "ink",
      "sub": "inkMuted",
      "item": "deviceRow",
      "itemBorder": "deviceBorder",
      "itemInk": "deviceInk",
      "current": "deviceActive",
      "currentInk": "secondaryAccentInk",
      "focus": "accent",
      "border": "fill"
    },
    "clock": {
      "bg": "invertedFill",
      "ink": "invertedInk",
      "sub": "invertedInkMuted",
      "item": "invertedFillHover",
      "itemBorder": "invertedDivider",
      "itemInk": "invertedInk",
      "current": "accent",
      "currentInk": "accentInk",
      "focus": "accent",
      "border": "invertedFill"
    },
    "workspace": {
      "bg": "altFill",
      "ink": "altFillInk",
      "sub": "altFillInk",
      "item": "slotOccupied",
      "itemBorder": "slotBorder",
      "itemInk": "slotOccupiedInk",
      "current": "slotCurrent",
      "currentInk": "slotCurrentInk",
      "focus": "accent",
      "border": "altFill"
    },
    "power": {
      "bg": "panel",
      "ink": "panelInk",
      "sub": "panelSub",
      "item": "panelItem",
      "itemBorder": "panelItemBorder",
      "itemInk": "panelInk",
      "current": "notice",
      "currentInk": "noticeInk",
      "focus": "accent",
      "border": "panel"
    }
  },
  "panelKind": {
    "battery": "dock",
    "volume": "dock",
    "microphone": "dock",
    "brightness": "dock",
    "network": "dock",
    "bluetooth": "dock",
    "clock": "clock",
    "workspace": "workspace",
    "power": "power"
  },
  "powerButtons": {
    "lock": [
      "panelItem",
      "panelInk"
    ],
    "suspend": [
      "panelItem",
      "panelInk"
    ],
    "logout": [
      "panelItem",
      "panelInk"
    ],
    "reboot": [
      "panelItem",
      "panelInk"
    ],
    "poweroff": [
      "critical",
      "criticalInk"
    ],
    "cancel": [
      "panelItem",
      "panelInk"
    ],
    "confirm": [
      "critical",
      "criticalInk"
    ]
  },
  "bar": {
    "expanded": 96,
    "compact": 56,
    "horizontal": 44,
    "horizontalCompact": 34,
    "panelWidth": 268
  },
  "edge": {
    "expanded": 6,
    "compact": 5
  },
  "fill": {
    "subtle": 0.09
  },
  "shadow": {
    "contact": {
      "y": 2,
      "blur": 6,
      "alpha": 0.18
    },
    "ambient": {
      "y": 12,
      "blur": 28,
      "alpha": 0.26
    }
  },
  "motion": {
    "expandMs": 260,
    "collapseMs": 170,
    "fadeMs": 120,
    "easing": "outCubic",
    "expandCurve": [
      0.2,
      0,
      0,
      1
    ],
    "collapseCurve": [
      0.4,
      0,
      1,
      1
    ],
    "lift": [
      0,
      0
    ],
    "crossfade": {
      "rowOutMs": 60,
      "contentInDelayMs": 190,
      "contentInMs": 120,
      "contentOutMs": 60,
      "rowInDelayMs": 120,
      "rowInMs": 90
    },
    "peek": {
      "ms": 140,
      "holdMs": 1200,
      "curve": [
        0.2,
        0,
        0,
        1
      ]
    },
    "close": {
      "shrinkMs": 170,
      "curve": [
        0.4,
        0,
        1,
        1
      ]
    }
  },
  "glyphs": [
    "#####/#...#/#.#.#/#...#/#####",
    "..#../..#../#####/..#../..#..",
    "#...#/.#.#./..#../.#.#./#...#",
    "#.#.#/#.#.#/#.#.#/#.#.#/#.#.#",
    "..#../.###./#####/.###./..#..",
    "###../#..../#####/....#/..###",
    "#####/...../#####/...../#####",
    "#####/#...#/#...#/#...#/#####",
    "..#../.#.#./#...#/.#.#./..#..",
    "#...#/##.##/#.#.#/#...#/#...#",
    "#####/.###./..#../.###./#####",
    "..#../.###./#.#.#/..#../..#..",
    "..#../..#../#.#.#/.###./..#..",
    "##.##/##.##/...../##.##/##.##",
    "#...#/..#../#.#.#/..#../#...#",
    "#####/#..../#.###/#...#/#####",
    "..###/.#.../#####/...#./###..",
    "#...#/#...#/#####/#...#/#...#",
    ".###./#...#/#.#.#/#...#/.###.",
    "#.#.#/.#.#./#.#.#/.#.#./#.#.#"
  ],
  "codes": {
    "titles": {
      "clock": "Calendar",
      "workspace": "Workspaces",
      "storage": "Storage",
      "notifications": "Notifications",
      "battery": "Battery",
      "network": "Network",
      "bluetooth": "Bluetooth",
      "power": "Power",
      "taskbar": "Windows",
      "layout": "Layout",
      "polkit": "Authentication",
      "config": "Configuration",
      "volume": "Volume",
      "microphone": "Microphone",
      "brightness": "Brightness",
      "tray": "Tray",
      "wallpaper": "Wallpaper"
    },
    "sections": {
      "volume": "OUTPUT",
      "microphone": "INPUT",
      "battery": "PROFILE"
    },
    "deviceTags": {
      "active": "ACT",
      "ready": "RDY"
    },
    "windowTags": {
      "active": "ACT",
      "minimized": "MIN",
      "maximized": "MAX",
      "fullscreen": "FUL"
    },
    "words": {
      "muted": "MUTE",
      "off": "OFF",
      "unavailable": "N/A",
      "error": "ERR",
      "notifications": "MSG",
      "urgent": "!",
      "storage": "USB",
      "encrypted": "ENC",
      "dnd": "DND",
      "on": "ON",
      "wired": "ETH",
      "percent": "%"
    },
    "strip": {
      "clock": [
        "01",
        "CLK"
      ],
      "workspaces": [
        "02",
        "WRK"
      ],
      "windows": [
        "03",
        "WIN"
      ],
      "storage": [
        "04",
        "STO"
      ],
      "tray": [
        "05",
        "TRY"
      ],
      "notifications": [
        "06",
        "NTF"
      ],
      "system": [
        "07",
        "SYS"
      ],
      "battery": [
        "07",
        "BAT"
      ],
      "volume": [
        "07",
        "VOL"
      ],
      "microphone": [
        "07",
        "MIC"
      ],
      "brightness": [
        "07",
        "BRI"
      ],
      "network": [
        "07",
        "NET"
      ],
      "bluetooth": [
        "07",
        "BLU"
      ]
    }
  },
  "icon": {
    "viewBox": 16,
    "stroke": 1.6,
    "strokeHeavy": 1.8,
    "battery": "M3 4.5h8.5a1 1 0 011 1v5a1 1 0 01-1 1H3a1 1 0 01-1-1v-5a1 1 0 011-1zM13 6.5v3",
    "batteryFill": "M3.5 6h6.5v4H3.5z",
    "volume": "M2 6h3l4-3v10l-4-3H2zM11.5 5.5a3.5 3.5 0 010 5",
    "volumeMuted": "M2 6h3l4-3v10l-4-3H2zM11 6l4 4M15 6l-4 4",
    "microphone": "M8 2a2 2 0 012 2v3a2 2 0 01-4 0V4a2 2 0 012-2zM4 8a4 4 0 008 0M8 12v2",
    "microphoneMuted": "M8 2a2 2 0 012 2v3a2 2 0 01-4 0V4a2 2 0 012-2zM4 8a4 4 0 008 0M8 12v2M2 2l12 12",
    "brightness": "M5 8a3 3 0 106 0a3 3 0 10-6 0M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M12.6 3.4l-1.4 1.4M4.8 11.2l-1.4 1.4",
    "network": "M2 6a9 9 0 0112 0M4.5 8.8a5.5 5.5 0 017 0M7 11.5a2 2 0 012 0",
    "networkWired": "M3 3h10v6H3zM8 9v4M5 13h6",
    "bluetooth": "M5 4.5l6 6-3 3V2.5l3 3-6 6",
    "power": "M8 2.4v5M4.5 4.6a5.2 5.2 0 107 0",
    "themeLight": "M5 8a3 3 0 106 0a3 3 0 10-6 0M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M12.6 3.4l-1.4 1.4M4.8 11.2l-1.4 1.4",
    "themeDark": "M13.2 8.4A5.2 5.2 0 017.6 2.8a5.2 5.2 0 105.6 5.6z",
    "notifications": "M4 11V7a4 4 0 018 0v4l1.5 1.5H2.5L4 11zM6.5 13.5a1.5 1.5 0 003 0",
    "storage": "M5 5h6a1 1 0 011 1v7a1 1 0 01-1 1H5a1 1 0 01-1-1V6a1 1 0 011-1zM6 5V2h4v3",
    "encrypted": "M4 7h8a1 1 0 011 1v5a1 1 0 01-1 1H4a1 1 0 01-1-1V8a1 1 0 011-1zM5 7V5a3 3 0 016 0v2",
    "taskbar": "M2 3h12v10H2zM2 6h12",
    "layout": "M2 3h12v10H2zM8 3v10M8 8h6",
    "wallpaper": "M2 3h12v10H2zM2 11.5l3.5-3.5 3 3 2-2 3.5 3.5M10 5h2v2h-2z",
    "polkit": "M8 1.8l5 2v4c0 3-2.2 5.2-5 6.4c-2.8-1.2-5-3.4-5-6.4v-4z",
    "config": "M8 5.5a2.5 2.5 0 110 5a2.5 2.5 0 110-5zM8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2",
    "close": "M4 4l8 8M12 4l-8 8"
  },
  "pattern": {
    "none": {
      "kind": "none"
    },
    "dots": {
      "kind": "dots",
      "period": 6,
      "radius": 1.1,
      "alpha": 0.35
    },
    "stripes": {
      "kind": "stripes",
      "angle": 45,
      "period": 8,
      "width": 2,
      "alpha": 0.25
    },
    "stripesReverse": {
      "kind": "stripes",
      "angle": -45,
      "period": 8,
      "width": 2,
      "alpha": 0.25
    },
    "horizontal": {
      "kind": "stripes",
      "angle": 0,
      "period": 4,
      "width": 1,
      "alpha": 0.25
    },
    "checker": {
      "kind": "checker",
      "cell": 3,
      "alpha": 0.25
    },
    "dashed": {
      "kind": "dashed",
      "dash": 3,
      "gap": 2,
      "width": 1,
      "alpha": 0.7
    },
    "corners": {
      "kind": "corners",
      "length": 6,
      "width": 1.5,
      "inset": 4,
      "alpha": 0.8
    },
    "plusCorners": {
      "kind": "plusCorners",
      "size": 7,
      "width": 1,
      "inset": 4,
      "alpha": 0.7
    }
  },
  "decor": {
    "platePattern": "none",
    "clockPattern": "none",
    "workspacePattern": "none",
    "dockPattern": "none",
    "decorTilePattern": "none",
    "decorText": "",
    "lockBackdropPattern": "none",
    "greeterBackdropPattern": "none",
    "indicator": {
      "notice": "none",
      "warning": "none",
      "critical": "none",
      "error": "none",
      "muted": "none",
      "encrypted": "none",
      "urgent": "none",
      "emptySlot": "none",
      "unavailable": "none"
    }
  }
};
