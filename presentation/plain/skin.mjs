// Pure: the plain skin's rules (skins/plain/icons.json) applied to a contract snapshot.
// No Qt here; QML (PlainItem, PlainPopover) and node tests load the same file. Whether an
// icon name exists in the installed theme is QML's question (Quickshell.hasThemeIcon); this
// only says which name the skin asks for.

const LEVEL_COLOR = { notice: "notice", warning: "warning", critical: "critical" };

// when: { state: s | [s], level: l | [l], detail: { field: { eq, lt, lte, gt, gte } } }
export function matches(when, c) {
  if (!when) return true;
  const one = (want, v) => (Array.isArray(want) ? want.includes(v) : want === v);
  if (when.state !== undefined && !one(when.state, c.state)) return false;
  if (when.level !== undefined && !one(when.level, c.level)) return false;
  for (const [field, test] of Object.entries(when.detail ?? {})) {
    const v = (c.detail ?? {})[field];
    if ("eq" in test && v !== test.eq) return false;
    for (const [op, f] of [["lt", (a, b) => a < b], ["lte", (a, b) => a <= b], ["gt", (a, b) => a > b], ["gte", (a, b) => a >= b]]) {
      if (op in test && !(typeof v === "number" && f(v, test[op]))) return false;
    }
  }
  return true;
}

// "battery-level-{percent:10}-symbolic": {field} is the detail value, {field:10} floors
// it to tens, clamped to 0..100 (battery icons come in tens). Unknown → "" (no icon).
export function fill(template, detail) {
  let bad = false;
  const out = template.replace(/\{(\w+)(?::(\d+))?\}/g, (_, field, step) => {
    const v = (detail ?? {})[field];
    if (v === null || v === undefined) { bad = true; return ""; }
    if (!step) return String(v);
    const n = Math.min(100, Math.max(0, Math.floor(Number(v) / Number(step)) * Number(step)));
    return Number.isFinite(n) ? String(n) : ((bad = true), "");
  });
  return bad ? "" : out;
}

// → { hidden, icon (name or ""), color (token key), text, style, sub }
// `color`: the level wins when it isn't normal (a low battery is red whatever the rule says);
// otherwise the rule's tint, otherwise "fg". An item is never hidden in state "error".
export function present(entry, c) {
  const e = entry ?? {};
  const rule = (e.rules ?? []).find((r) => matches(r.when, c)) ?? {};
  const hidden = c.state !== "error" && (e.hide ?? []).some((w) => matches(w, c));
  const textMode = rule.text ?? "label";
  const text = textMode === "none" ? ""
    : textMode.startsWith("detail:") ? String((c.detail ?? {})[textMode.slice(7)] ?? "")
    : c.label;
  return {
    hidden,
    icon: rule.icon ? fill(rule.icon, c.detail) : "",
    color: LEVEL_COLOR[c.level] ?? rule.tint ?? "fg",
    text,
    style: e.style ?? "label",
    sub: e.sub ? String((c.detail ?? {})[e.sub] ?? "") : "",
  };
}

// Popover lines: [{ title, value }] for the fields the skin names, skipping empty ones.
export function lines(entry, c) {
  return ((entry ?? {}).popover?.lines ?? [])
    .map((l) => ({ title: l.title, value: (c.detail ?? {})[l.field] }))
    .filter((l) => l.value !== undefined && l.value !== null && l.value !== "")
    .map((l) => ({ title: l.title, value: typeof l.value === "object" ? JSON.stringify(l.value) : String(l.value) }));
}

// The popover's meter: a 0..100 number from the named detail field, or null.
export function meter(entry, c) {
  const f = (entry ?? {}).popover?.meter;
  const v = f ? (c.detail ?? {})[f] : null;
  return typeof v === "number" ? Math.min(100, Math.max(0, v)) : null;
}

// Every token key the QML reads, so a token file missing one fails the node test, not the bar.
export const TOKEN_KEYS = {
  colors: ["bar", "fg", "dim", "notice", "warning", "critical", "popover", "popoverBorder", "button", "buttonFg",
    "buttonDisabledFg", "focus", "meterTrack", "meterFill", "attention", "field"],
  spacing: ["barPadding", "itemGap", "labelGap", "popoverPadding", "popoverGap", "buttonGap", "buttonPadX"],
  radii: ["popover", "button", "meter", "attention"],
  type: ["label", "time", "date", "workspace", "popoverTitle", "popoverBody", "popoverDim", "button"],
  icon: ["bar", "popover", "tray"],
  popover: ["width", "buttonHeight", "meterHeight", "dialogWidth", "cardWidth", "cardIcon", "launcherWidth", "launcherRows", "rowHeight", "rowIcon"],
};

export const EMPTY_TOKENS = {
  colors: { bar: "#000000", fg: "#ffffff", dim: "#888888", notice: "#ffaa00", warning: "#ffaa00", critical: "#ff4444",
    popover: "#111111", popoverBorder: "#333333", button: "#222222", buttonFg: "#ffffff", buttonDisabledFg: "#666666",
    focus: "#ffffff", meterTrack: "#333333", meterFill: "#ffffff", attention: "#ffaa00", field: "#111111" },
  spacing: { barPadding: 4, itemGap: 8, labelGap: 2, popoverPadding: 8, popoverGap: 6, buttonGap: 4, buttonPadX: 8 },
  radii: { popover: 4, button: 3, meter: 2, attention: 3 },
  type: { label: 11, time: 14, date: 10, workspace: 14, popoverTitle: 14, popoverBody: 12, popoverDim: 10, button: 12 },
  icon: { bar: 18, popover: 20, tray: 18 },
  popover: { width: 260, buttonHeight: 28, meterHeight: 6, dialogWidth: 340, cardWidth: 320, cardIcon: 36,
    launcherWidth: 360, launcherRows: 8, rowHeight: 32, rowIcon: 20 },
};

export function checkTokens(t) {
  const problems = [];
  for (const [group, keys] of Object.entries(TOKEN_KEYS)) {
    for (const k of keys) if (!t || !t[group] || t[group][k] === undefined) problems.push(`${group}.${k} missing`);
  }
  for (const e of Object.values(t?.colors ?? {})) if (!/^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(e)) problems.push(`color ${e} isn't #rrggbb`);
  return problems;
}
