// Pure: config file text → { ok, config, errors } or { ok: false, parseError }.
// JSON plus `//` line comments (outside strings; the example config uses them). Invalid
// values fall back to their default, one key at a time.
import { DEFAULTS } from "./defaults.mjs";

// "plain" is the pre-Stage-10b name of "skin" (the active skin, plain by default): accepted,
// turned into "skin", with a notice.
const MODES = ["debug", "skin", "plain"];
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const intIn = (lo, hi) => (v) => Number.isInteger(v) && v >= lo && v <= hi
  ? null : `must be an integer from ${lo} to ${hi}`;
const oneOf = (...xs) => (v) => xs.includes(v) ? null : `must be one of ${xs.map((x) => `"${x}"`).join(", ")}`;
const str = (v) => typeof v === "string" ? null : "must be a string";
const bool = (v) => typeof v === "boolean" ? null : "must be true or false";
const argv = (v) => Array.isArray(v) && v.length > 0 && v.every((s) => typeof s === "string" && s !== "")
  ? null : "must be a non-empty list of strings (a command and its arguments)";

// Leaf keys and their validators. A validator returns null when the value is fine.
export const SCHEMA = {
  "bar.edge": oneOf("left", "right"),
  "bar.thickness": intIn(8, 400),
  "bar.compact": bool,
  "presentation.default": oneOf(...MODES),
  "presentation.overrides": (v) => isObj(v) && Object.values(v).every((m) => MODES.includes(m))
    ? null : `must map component names to "debug" or "skin"`,
  "compositor": oneOf("auto", "hyprland", "ext-workspace", "none"),
  "workspaces.count": intIn(1, 20),
  "workspaces.names": (v) => Array.isArray(v) && v.every((s) => typeof s === "string")
    ? null : "must be a list of strings",
  "clock.format": str,
  "clock.dateFormat": str,
  "battery.warnPercent": intIn(0, 100),
  "battery.criticalPercent": intIn(0, 100),
  "volume.step": intIn(1, 50),
  "brightness.step": intIn(1, 50),
  "power.confirmMs": intIn(1000, 120000),
  "dryRun": bool,
  // A scheme names skins/plain/tokens-<scheme>.json; a missing file falls back to dark.
  "appearance.skin": (v) => typeof v === "string" && /^[a-z][a-z0-9-]*$/.test(v) ? null : "must be a skin name (lowercase, e.g. \"plain\")",
  "appearance.motion": (v) => ["full", "reduced", "none"].includes(v) ? null : 'must be "full", "reduced" or "none"',
  "appearance.scheme": (v) => typeof v === "string" && /^[a-z][a-z0-9-]*$/.test(v) ? null : "must be a scheme name (lowercase, e.g. \"dark\")",
  "apps.terminal": argv,
  "layout.cycle": (v) => Array.isArray(v) && v.length >= 1 && v.every((s) => typeof s === "string" && /^[a-z][a-z_]*$/.test(s))
    ? null : "must be a list of layout names (lowercase letters and underscores)",
  "layout.mangoCycle": (v) => Array.isArray(v) && v.length >= 1 && v.every((s) => typeof s === "string" && /^[a-z][a-z_]*$/.test(s))
    ? null : "must be a list of MangoWC layout names (lowercase letters and underscores)",
  "notifications.enabled": bool,
  "notifications.external": oneOf("none", "swaync"),
  "notifications.dnd": bool,
  "notifications.timeoutMs": intIn(1000, 600000),
  "notifications.historyMax": intIn(1, 500),
  "notifications.popupsMax": intIn(1, 10),
  "notifications.savedMax": intIn(0, 500),
  "notifications.savedDays": intIn(1, 365),
  "polkit.enabled": bool,
  "storage.enabled": bool,
  "storage.automount": bool,
  "wallpaper.dir": str,
  "wallpaper.transition": oneOf("none", "simple", "fade", "left", "right", "top", "bottom", "wipe", "wave", "grow", "center", "any", "outer", "random"),
  "wallpaper.durationMs": intIn(0, 10000),
  "wallpaper.resize": oneOf("crop", "fit", "stretch", "no"),
  "lock.fallback": argv,
  // Clamped to 0–3000 below (with a notice), not refused.
  "lock.transitionMaxMs": (v) => Number.isInteger(v) ? null : "must be an integer (milliseconds)",
  "lock.allowEmpty": bool,
  "polkit.timeoutMs": intIn(2000, 600000),
  "deadlines.serviceReadyMs": intIn(100, 120000),
  "deadlines.processMs": intIn(100, 120000),
};

function clone(v) {
  return JSON.parse(JSON.stringify(v));
}

// Removes `//` comments that are outside strings; everything else (line breaks included,
// so JSON.parse's positions still point at the right line) is kept.
export function stripComments(text) {
  const s = String(text ?? "");
  let out = "", inStr = false, esc = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inStr) {
      out += c;
      if (esc) esc = false;
      else if (c === "\\") esc = true;
      else if (c === '"') inStr = false;
    } else if (c === '"') {
      inStr = true;
      out += c;
    } else if (c === "/" && s[i + 1] === "/") {
      while (i < s.length && s[i] !== "\n") i++;
      if (i < s.length) out += "\n";
    } else {
      out += c;
    }
  }
  return out;
}

export function parseConfig(text) {
  let raw;
  try {
    raw = JSON.parse(stripComments(text));
  } catch (e) {
    return { ok: false, parseError: String(e.message ?? e) };
  }
  if (!isObj(raw)) return { ok: false, parseError: "top level must be a JSON object" };

  const config = clone(DEFAULTS);
  const errors = [];

  // Unknown keys are reported, so a typo never silently does nothing.
  for (const [section, value] of Object.entries(raw)) {
    if (!hasOwn(DEFAULTS, section)) {
      errors.push({ key: section, message: "unknown key (ignored)" });
    } else if (isObj(DEFAULTS[section])) {
      if (!isObj(value)) {
        errors.push({ key: section, message: "must be an object (using defaults)" });
        continue;
      }
      for (const k of Object.keys(value)) {
        if (!hasOwn(SCHEMA, `${section}.${k}`)) errors.push({ key: `${section}.${k}`, message: "unknown key (ignored)" });
      }
    }
  }

  for (const [path, check] of Object.entries(SCHEMA)) {
    const [a, b] = path.split(".");
    const parent = b === undefined ? raw : raw[a];
    if (!isObj(parent)) continue;
    const key = b ?? a;
    if (!hasOwn(parent, key)) continue;
    const problem = check(parent[key]);
    if (problem) {
      errors.push({ key: path, message: `${problem} (using default)` });
    } else if (b === undefined) {
      config[a] = clone(parent[key]);
    } else {
      config[a][b] = clone(parent[key]);
    }
  }

  if (config.battery.criticalPercent > config.battery.warnPercent) {
    errors.push({ key: "battery.criticalPercent", message: "must not exceed warnPercent (using defaults for both)" });
    config.battery = clone(DEFAULTS.battery);
  }

  // Notices: accepted, but worth saying (the config contract shows them at level notice).
  const notices = [];
  const alias = (where) => notices.push({ key: where, message: '"plain" is now called "skin" (accepted as an alias)' });
  if (config.presentation.default === "plain") { config.presentation.default = "skin"; alias("presentation.default"); }
  for (const [k, v] of Object.entries(config.presentation.overrides)) {
    if (v === "plain") { config.presentation.overrides[k] = "skin"; alias(`presentation.overrides.${k}`); }
  }
  const hold = config.lock.transitionMaxMs;
  if (hold < 0 || hold > 3000) {
    config.lock.transitionMaxMs = Math.max(0, Math.min(3000, hold));
    notices.push({ key: "lock.transitionMaxMs", message: `${hold} is outside 0–3000; using ${config.lock.transitionMaxMs}` });
  }

  return { ok: true, config, errors, notices };
}
