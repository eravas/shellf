// Pure: skin manifests (skins/<name>/skin.json), layouts (skins/<name>/layout.json), the
// fallback chain and the bar's geometry. No Qt; the QML side (SkinHost.qml) reads the files
// and checks what only a running engine can (QML modules importable, files compiling).

// Components a layout may name (the contracts shell.qml gives every bar), in today's order.
export const COMPONENTS = ["clock", "notifications", "launcher", "workspace", "layout", "volume", "microphone",
  "brightness", "battery", "network", "bluetooth", "storage", "power", "tray", "polkit", "config", "wallpaper"];
// Surfaces a skin may provide, and the ones shellf hosts (switcher: declared, no host yet).
// The four windows of Stage 10d (WINDOWS) each have a host in presentation/ that keeps the
// window, keys, secrets and deadlines; the skin's file is only the view. A skin that doesn't
// provide one gets plain's view for it.
export const WINDOWS = ["polkit", "storageUnlock", "launcher", "notificationPopups"];
export const SURFACES = ["bar", "lock", "background", "switcher"].concat(WINDOWS);
export const HOSTED = ["bar", "lock", "background"].concat(WINDOWS);
export const GROUPS = ["top", "middle", "bottom"];
// In-bar expansion (Stage 10c): how a module opens, and the skin's motion tokens for it.
export const EXPANSIONS = ["popover", "inBar"];
export const EASINGS = ["linear", "outCubic", "inOutCubic", "outQuad", "inOutQuad", "outBack"];
export const DEFAULT_MOTION = { expandMs: 180, collapseMs: 140, fadeMs: 90, easing: "outCubic", expandCurve: null, collapseCurve: null, lift: null, crossfade: null };
// crossfade (Stage 10e): how a module that transforms into its expanded form (a view with
// expandedOverlay) hands over to it, ms: { rowOutMs, contentInDelayMs, contentInMs,
// contentOutMs, rowInDelayMs, rowInMs }. Without it the collapsed view goes at once.
export const CROSSFADE_KEYS = ["rowOutMs", "contentInDelayMs", "contentInMs", "contentOutMs", "rowInDelayMs", "rowInMs"];
// lift (Stage 10e): [dx, dy] px, −16..16: the open panel sits dx away from the bar and dy down
// (negative: up), scaled by the expansion's progress (brut: 2 px out, 3 px up).
// expandCurve / collapseCurve (Stage 10e): a CSS cubic-bezier [x1, y1, x2, y2] (x in 0..1)
// that replaces `easing` for that direction (brut's curves from changes.md §4).
const isCurve = (v) => Array.isArray(v) && v.length === 4 && v.every((n) => typeof n === "number" && Number.isFinite(n)) && v[0] >= 0 && v[0] <= 1 && v[2] >= 0 && v[2] <= 1;
// The bar when no layout applies (debug, or a skin without layout.json): today's bar.
export const DEFAULT_LAYOUT = { groups: [{ name: "top", components: COMPONENTS.slice() }], padding: null, gap: null };

const NAME = /^[a-z][a-z0-9-]*$/;
// A QML import: dotted identifiers, optionally a version ("QtQuick 2.15"). Nothing else can
// reach the probe's generated source.
const MODULE = /^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)*( [0-9]+(\.[0-9]+)?)?$/;
const QMLFILE = /^[A-Za-z0-9_][A-Za-z0-9_.-]*\.qml$/;            // a file name in the skin's QML dir
const RELDIR = /^(\.|\.\.|[A-Za-z0-9_][A-Za-z0-9_.-]*)(\/(\.\.|[A-Za-z0-9_][A-Za-z0-9_.-]*))*$/;   // relative, no "//"
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const intIn = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const FILE_KEYS = ["item", "items", "popover", "lock", "background", "regions", "data", "groupFrame", "spacer", "shadow", "externalTheme"].concat(WINDOWS);
// files.shadow (Stage 10e): the in-bar panel's 9-slice shadow, a PNG relative to the skin's
// QML directory, square, 2·border + 2 px (as common/shadow.png); not compiled by the probe.
const PNGFILE = /^[A-Za-z0-9_][A-Za-z0-9_.-]*(\/[A-Za-z0-9_][A-Za-z0-9_.-]*)*\.png$/;
const JSONFILE = /^[A-Za-z0-9_][A-Za-z0-9_.-]*(\/[A-Za-z0-9_][A-Za-z0-9_.-]*)*\.json$/;
const TOP_KEYS = ["name", "version", "provides", "requires", "fallback", "qml", "files", "bar", "options"];

// raw: the parsed skin.json; dir: the directory's name (a manifest names itself).
// Returns { ok, errors, warnings, manifest } with every optional field filled in.
export function validateManifest(raw, dir) {
  const errors = [], warnings = [];
  if (!isObj(raw)) return { ok: false, errors: ["skin.json must be a JSON object"], warnings, manifest: null };
  for (const k of Object.keys(raw)) if (!TOP_KEYS.includes(k)) errors.push(`unknown key "${k}"`);
  if (typeof raw.name !== "string" || !NAME.test(raw.name)) errors.push("name must be a skin name (lowercase letters, digits, -)");
  else if (dir !== undefined && raw.name !== dir) errors.push(`name "${raw.name}" does not match its directory "${dir}"`);
  if (raw.version !== 1) errors.push("version must be 1");
  const provides = Array.isArray(raw.provides) ? raw.provides : [];
  if (!Array.isArray(raw.provides) || provides.length === 0) errors.push("provides must be a non-empty list");
  for (const s of provides) if (!SURFACES.includes(s)) errors.push(`provides: unknown surface "${s}"`);
  if (new Set(provides).size !== provides.length) errors.push("provides: listed twice");
  if (provides.includes("switcher")) warnings.push("provides switcher, which has no host yet (ignored)");

  const req = raw.requires === undefined ? {} : raw.requires;
  const modules = isObj(req) && req.qmlModules !== undefined ? req.qmlModules : [];
  if (!isObj(req)) errors.push("requires must be an object");
  else for (const k of Object.keys(req)) if (k !== "qmlModules") errors.push(`requires: unknown key "${k}"`);
  if (!Array.isArray(modules) || !modules.every((m) => typeof m === "string" && MODULE.test(m)))
    errors.push("requires.qmlModules must be a list of QML module names (e.g. \"QtQuick3D\")");

  const fallback = raw.fallback === undefined ? "" : raw.fallback;
  if (fallback !== "" && (typeof fallback !== "string" || !NAME.test(fallback))) errors.push("fallback must be a skin name");
  else if (fallback !== "" && fallback === raw.name) errors.push("fallback names the skin itself");

  const qml = raw.qml === undefined ? "." : raw.qml;
  if (typeof qml !== "string" || !RELDIR.test(qml)) errors.push("qml must be a relative directory");

  const files = raw.files === undefined ? {} : raw.files;
  if (!isObj(files)) errors.push("files must be an object");
  else {
    for (const [k, v] of Object.entries(files)) {
      if (!FILE_KEYS.includes(k)) errors.push(`files: unknown key "${k}"`);
      else if (k === "items") {
        if (!isObj(v)) errors.push("files.items must map component names to files");
        else for (const [c, f] of Object.entries(v)) {
          if (!COMPONENTS.includes(c)) errors.push(`files.items: unknown component "${c}"`);
          if (typeof f !== "string" || !QMLFILE.test(f)) errors.push(`files.items.${c} must be a .qml file name`);
        }
      } else if (k === "shadow") { if (typeof v !== "string" || !PNGFILE.test(v)) errors.push("files.shadow must be a relative .png path"); }
      else if (k === "externalTheme") { if (typeof v !== "string" || !JSONFILE.test(v)) errors.push("files.externalTheme must be a relative .json path"); }
      else if (typeof v !== "string" || !QMLFILE.test(v)) errors.push(`files.${k} must be a .qml file name`);
    }
    const need = { bar: "item", lock: "lock", background: "background" };
    for (const w of WINDOWS) need[w] = w;   // provides polkit → files.polkit, ...
    for (const [s, k] of Object.entries(need)) if (provides.includes(s) && !files[k]) errors.push(`provides ${s} but files.${k} is missing`);
  }

  const bar = raw.bar === undefined ? {} : raw.bar;
  let thickness = { expanded: null, compact: null }, ground = "self";
  let expansion = "popover", expansionWidth = 360;
  const motion = Object.assign({}, DEFAULT_MOTION);
  if (!isObj(bar)) errors.push("bar must be an object");
  else {
    for (const k of Object.keys(bar)) if (!["thickness", "ground", "expansion", "expansionWidth", "motion"].includes(k)) errors.push(`bar: unknown key "${k}"`);
    if (bar.expansion !== undefined) {
      if (!EXPANSIONS.includes(bar.expansion)) errors.push(`bar.expansion must be ${EXPANSIONS.map((e) => `"${e}"`).join(" or ")}`);
      else expansion = bar.expansion;
    }
    if (bar.expansionWidth !== undefined) {
      if (!intIn(bar.expansionWidth, 120, 1200)) errors.push("bar.expansionWidth must be an integer from 120 to 1200");
      else expansionWidth = bar.expansionWidth;
    }
    if (bar.motion !== undefined) {
      if (!isObj(bar.motion)) errors.push("bar.motion must be an object");
      else for (const [k, v] of Object.entries(bar.motion)) {
        if (!(k in DEFAULT_MOTION)) errors.push(`bar.motion: unknown key "${k}"`);
        else if (k === "easing") { if (!EASINGS.includes(v)) errors.push(`bar.motion.easing must be one of ${EASINGS.join(", ")}`); else motion.easing = v; }
        else if (k === "crossfade") {
          if (!isObj(v) || Object.keys(v).length !== CROSSFADE_KEYS.length || !CROSSFADE_KEYS.every((c) => intIn(v[c], 0, 2000)))
            errors.push(`bar.motion.crossfade must have ${CROSSFADE_KEYS.join(", ")}, each an integer from 0 to 2000 (ms)`);
          else motion.crossfade = Object.assign({}, v);
        }
        else if (k === "lift") { if (!(Array.isArray(v) && v.length === 2 && v.every((n) => intIn(n, -16, 16)))) errors.push("bar.motion.lift must be [dx, dy], integers from -16 to 16"); else motion.lift = v.slice(); }
        else if (k === "expandCurve" || k === "collapseCurve") { if (!isCurve(v)) errors.push(`bar.motion.${k} must be [x1, y1, x2, y2] with x1 and x2 from 0 to 1`); else motion[k] = v.slice(); }
        else if (!intIn(v, 0, 2000)) errors.push(`bar.motion.${k} must be an integer from 0 to 2000 (ms)`);
        else motion[k] = v;
      }
    }
    if (bar.thickness !== undefined) {
      if (!isObj(bar.thickness)) errors.push("bar.thickness must be an object");
      else {
        for (const k of Object.keys(bar.thickness)) if (!["expanded", "compact"].includes(k)) errors.push(`bar.thickness: unknown key "${k}"`);
        for (const k of ["expanded", "compact"]) {
          const v = bar.thickness[k];
          if (v === undefined) continue;
          if (!intIn(v, 8, 400)) errors.push(`bar.thickness.${k} must be an integer from 8 to 400`);
          else thickness[k] = v;
        }
      }
    }
    if (bar.ground !== undefined) {
      if (bar.ground !== "self" && bar.ground !== "background") errors.push('bar.ground must be "self" or "background"');
      else ground = bar.ground;
    }
    if (ground === "background" && !provides.includes("background")) errors.push('bar.ground "background" needs provides background');
  }
  const options = raw.options === undefined ? {} : raw.options;
  if (!isObj(options)) errors.push("options must be an object");

  if (errors.length > 0) return { ok: false, errors, warnings, manifest: null };
  return {
    ok: true, errors, warnings,
    manifest: {
      name: raw.name, version: 1, provides: provides.slice(), modules: modules.slice(), fallback, qml,
      files: Object.assign({ items: {} }, JSON.parse(JSON.stringify(files))),
      bar: { thickness, ground, expansion, expansionWidth, motion }, options: JSON.parse(JSON.stringify(options)),
    },
  };
}

// raw: the parsed layout.json. { groups: [{ name, components, frame?, gap? }], padding?, gap? }.
// A group's gap (Stage 10e) replaces the layout's between that group's regions (a dock whose
// rows touch: 0).
// frame (Stage 10e): how the group's frame meets an expanded region of the group, "wrap"
// (the default: the frame grows around the panel) or "overflow" (the frame keeps the bar's
// width and the panel overflows it sideways); regions.mjs frameRect computes it.
// Group names are top, middle, bottom (each at most once); a component appears at most once;
// an unknown component is an error. Components left out aren't on the bar.
export const FRAME_MODES = ["wrap", "overflow"];
export function validateLayout(raw) {
  const errors = [];
  if (!isObj(raw)) return { ok: false, errors: ["layout.json must be a JSON object"], layout: null };
  for (const k of Object.keys(raw)) if (!["groups", "padding", "gap"].includes(k)) errors.push(`unknown key "${k}"`);
  const groups = Array.isArray(raw.groups) ? raw.groups : null;
  if (!groups || groups.length === 0) errors.push("groups must be a non-empty list");
  const seenG = new Set(), seenC = new Set();
  for (const g of groups ?? []) {
    if (!isObj(g) || !GROUPS.includes(g.name)) { errors.push(`a group's name must be one of ${GROUPS.join(", ")}`); continue; }
    if (seenG.has(g.name)) errors.push(`group "${g.name}" listed twice`);
    seenG.add(g.name);
    for (const k of Object.keys(g)) if (!["name", "components", "frame", "gap"].includes(k)) errors.push(`group "${g.name}": unknown key "${k}"`);
    if (g.gap !== undefined && !intIn(g.gap, 0, 200)) errors.push(`group "${g.name}": gap must be an integer from 0 to 200`);
    if (g.frame !== undefined && !FRAME_MODES.includes(g.frame)) errors.push(`group "${g.name}": frame must be one of ${FRAME_MODES.join(", ")}`);
    if (!Array.isArray(g.components)) { errors.push(`group "${g.name}": components must be a list`); continue; }
    for (const c of g.components) {
      if (!COMPONENTS.includes(c)) errors.push(`group "${g.name}": unknown component "${c}"`);
      else if (seenC.has(c)) errors.push(`component "${c}" listed twice`);
      seenC.add(c);
    }
  }
  for (const k of ["padding", "gap"]) if (raw[k] !== undefined && !intIn(raw[k], 0, 200)) errors.push(`${k} must be an integer from 0 to 200`);
  if (errors.length > 0) return { ok: false, errors, layout: null };
  return {
    ok: true, errors,
    layout: { groups: groups.map((g) => ({ name: g.name, components: g.components.slice(), frame: g.frame ?? "wrap", gap: g.gap ?? null })), padding: raw.padding ?? null, gap: raw.gap ?? null },
  };
}

// The fallback chain. probe(name) → { ok, reason, fallback } for one skin. Starting at
// `start`, a skin that fails hands over to its fallback (plain when it names none or can't be
// read); plain failing ends at debug. A fallback already tried is skipped (to plain, else
// debug), so a cycle in the manifests ends. Returns { active, steps: [{ skin, ok, reason }] }.
export function resolveChain(start, probe) {
  const steps = [], seen = new Set();
  let name = start || "plain";
  while (name !== null) {
    seen.add(name);
    const r = probe(name);
    steps.push({ skin: name, ok: !!r.ok, reason: r.ok ? "" : (r.reason || "unusable") });
    if (r.ok) return { active: name, steps };
    const want = r.fallback || "plain";
    name = !seen.has(want) ? want : !seen.has("plain") ? "plain" : null;
  }
  return { active: "debug", steps };
}

// One line per step that didn't take, for the log, the dump and the config contract.
export function chainNotices(chain) {
  const out = [];
  for (let i = 0; i < chain.steps.length; i++) {
    const s = chain.steps[i];
    if (s.ok) continue;
    const next = i + 1 < chain.steps.length ? chain.steps[i + 1].skin : chain.active;
    out.push(`skin "${s.skin}": ${s.reason}; using ${next}`);
  }
  return out;
}

// The bar's thickness: the skin's declaration wins over the config's bar.thickness, which
// stays the default. Compact without a declaration is the expanded thickness (no change).
//   cfgThickness: config bar.thickness; manifest: the active skin's (or null for debug).
export function barGeometry(cfgThickness, manifest) {
  const t = manifest ? manifest.bar.thickness : { expanded: null, compact: null };
  const expanded = t.expanded ?? cfgThickness;
  const compact = t.compact ?? expanded;
  const who = manifest ? `skin ${manifest.name}` : "";
  return {
    expanded, compact, ground: manifest ? manifest.bar.ground : "self",
    source: { expanded: t.expanded !== null ? who : "config bar.thickness", compact: t.compact !== null ? who : "none declared (= expanded)" },
  };
}

// How an in-bar expansion moves, from the config's appearance.motion and the skin's tokens.
//   full:    the geometry moves over expandMs / collapseMs with the skin's easing
//   reduced: nothing moves; the expanded content fades in and out over fadeMs
//   none:    it changes at once
// Returns { geometryMs, fadeMs, easing } for one direction ("expand" | "collapse").
export function motionPlan(policy, tokens, dir) {
  const t = Object.assign({}, DEFAULT_MOTION, tokens ?? {});
  if (policy === "none") return { geometryMs: 0, fadeMs: 0, easing: "linear", curve: null, crossfade: null };
  if (policy === "reduced") return { geometryMs: 0, fadeMs: t.fadeMs, easing: "linear", curve: null, crossfade: null };
  const curve = dir === "collapse" ? t.collapseCurve : t.expandCurve;
  return { geometryMs: dir === "collapse" ? t.collapseMs : t.expandMs, fadeMs: 0, easing: t.easing, curve: curve ?? null, crossfade: t.crossfade ?? null };
}
