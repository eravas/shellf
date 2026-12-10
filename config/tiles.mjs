// Pure: tile registry, aliases, validation, and normalization for bar.tiles.

export const SYSTEM_ITEMS = ["battery", "volume", "microphone", "brightness", "network", "bluetooth"];
// Tiles that hold rows, and the rows they hold unless `items` says otherwise. `system` itself is
// the collapsible one (metrics, battery, theme, power); given `items`, it is a plain group of those rows.
export const GROUPS = {
  battery: ["battery"], audio: ["volume", "microphone"], display: ["brightness"], network: ["network", "bluetooth"],
  system: ["cpu", "memory", "disk", "battery", "theme", "power"],
};

export const TILE_CONTRACT = {
  clock: "clock",
  workspaces: "workspace",
  windows: "taskbar",
  storage: "storage",
  tray: "tray",
  notifications: "notifications",
  layout: "layout",
  wallpaper: "wallpaper",
  polkit: "polkit",
  config: "config",
  power: "power",
  theme: "theme",
  battery: "battery",
  volume: "volume",
  microphone: "microphone",
  brightness: "brightness",
  network: "network",
  bluetooth: "bluetooth",
};

const _types = Object.keys(TILE_CONTRACT);
_types.push("audio", "display", "system", "decor");
export const TILE_TYPES = _types;
export const TILE_ALIASES = { buffer: "decor", workspace: "workspaces", taskbar: "windows" };

export const DEFAULT_TILES = [
  "clock", "workspaces", "windows", "storage", "tray", "notifications",
  "layout", "wallpaper", "polkit", "config", "decor", "display", "audio", "network", "system",
];

export const DEFAULT_CONDENSE_ORDER = ["wallpaper", "notifications", "tray", "workspaces", "clock", "windows"];

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const ALLOWED_KEYS = ["type", "fill", "pattern", "patternColor", "text", "weight", "minLength", "items"];

export function canonicalType(name) {
  if (typeof name !== "string") return "";
  const mapped = TILE_ALIASES[name] ?? name;
  return TILE_TYPES.includes(mapped) ? mapped : "";
}

export function validateTiles(v) {
  if (!Array.isArray(v)) return "must be a list of tile types or objects";
  for (let i = 0; i < v.length; i++) {
    const entry = v[i];
    if (typeof entry === "string") {
      if (canonicalType(entry) === "") return `bar.tiles[${i}]: unknown tile type "${entry}"`;
      continue;
    }
    if (!isObj(entry)) return `bar.tiles[${i}]: must be a tile type string or object`;
    for (const k of Object.keys(entry)) {
      if (!ALLOWED_KEYS.includes(k)) return `bar.tiles[${i}].${k}: unknown tile option`;
    }
    const ct = canonicalType(entry.type);
    if (ct === "") return `bar.tiles[${i}].type: must be a valid tile type`;
    if (hasOwn(entry, "fill") && (typeof entry.fill !== "string" || entry.fill === "")) {
      return `bar.tiles[${i}].fill: must be a non-empty colour hex or token role`;
    }
    if (hasOwn(entry, "patternColor") && (typeof entry.patternColor !== "string" || entry.patternColor === "")) {
      return `bar.tiles[${i}].patternColor: must be a non-empty colour hex or token role`;
    }
    if (hasOwn(entry, "pattern")) {
      const p = entry.pattern;
      const okStr = typeof p === "string" && p !== "";
      const okObj = isObj(p) && typeof p.kind === "string" && p.kind !== "";
      if (!okStr && !okObj) return `bar.tiles[${i}].pattern: must be a pattern name or { kind } object`;
    }
    if (hasOwn(entry, "text")) {
      if (ct !== "decor") return `bar.tiles[${i}].text: only valid on decor tiles`;
      if (typeof entry.text !== "string") return `bar.tiles[${i}].text: must be a string`;
    }
    if (hasOwn(entry, "weight")) {
      if (ct !== "decor") return `bar.tiles[${i}].weight: only valid on decor tiles`;
      if (typeof entry.weight !== "number" || !Number.isFinite(entry.weight) || entry.weight <= 0) {
        return `bar.tiles[${i}].weight: must be a positive number`;
      }
    }
    if (hasOwn(entry, "minLength")) {
      if (ct !== "decor") return `bar.tiles[${i}].minLength: only valid on decor tiles`;
      if (!Number.isInteger(entry.minLength) || entry.minLength < 0 || entry.minLength > 4000) {
        return `bar.tiles[${i}].minLength: must be an integer from 0 to 4000`;
      }
    }
    if (hasOwn(entry, "items")) {
      if (!hasOwn(GROUPS, ct)) return `bar.tiles[${i}].items: only valid on ${Object.keys(GROUPS).join(", ")} tiles`;
      if (!Array.isArray(entry.items) || entry.items.length === 0) {
        return `bar.tiles[${i}].items: must be a non-empty list of system item names`;
      }
      for (let j = 0; j < entry.items.length; j++) {
        if (typeof entry.items[j] !== "string" || !SYSTEM_ITEMS.includes(entry.items[j])) {
          return `bar.tiles[${i}].items[${j}]: must be one of ${SYSTEM_ITEMS.join(", ")}`;
        }
      }
    }
  }
  return null;
}

const isList = (v) => Array.isArray(v) || (v !== null && typeof v === "object" && typeof v.length === "number" && typeof v !== "string");
const toList = (v) => { const a = []; for (let i = 0; i < v.length; i++) a.push(v[i]); return a; };

export function normalizeTiles(rawTiles) {
  const list = isList(rawTiles) ? toList(rawTiles) : DEFAULT_TILES;
  const out = [];
  for (let i = 0; i < list.length; i++) {
    const raw = list[i];
    const obj = typeof raw === "string" ? { type: raw } : (isObj(raw) ? raw : { type: "" });
    const type = canonicalType(obj.type);
    if (type === "") continue;
    const isDecor = type === "decor";
    const chosen = hasOwn(GROUPS, type) && isList(obj.items) && obj.items.length > 0;
    const items = chosen ? toList(obj.items) : hasOwn(GROUPS, type) ? GROUPS[type].slice() : SYSTEM_ITEMS.includes(type) ? [type] : [];
    out.push({
      id: `t${i}`,
      type,
      decor: isDecor,
      contract: type === "system" && !chosen ? "system" : TILE_CONTRACT[type] ?? "",
      items,
      fill: typeof obj.fill === "string" && obj.fill !== "" ? obj.fill : "",
      pattern: hasOwn(obj, "pattern") ? (isObj(obj.pattern) ? Object.assign({}, obj.pattern) : obj.pattern) : null,
      patternColor: typeof obj.patternColor === "string" && obj.patternColor !== "" ? obj.patternColor : "",
      text: isDecor && typeof obj.text === "string" ? obj.text : null,
      weight: isDecor && typeof obj.weight === "number" && obj.weight > 0 ? obj.weight : 1,
      minLength: isDecor && Number.isInteger(obj.minLength) && obj.minLength >= 0 ? obj.minLength : 0,
    });
  }
  return out;
}

export function validateCondenseOrder(v) {
  if (!Array.isArray(v)) return "must be a list of tile type names";
  for (let i = 0; i < v.length; i++) {
    const ct = canonicalType(v[i]);
    if (ct === "" || ct === "decor") return `bar.condenseOrder[${i}]: must be a non-decor tile type`;
  }
  return null;
}

export function normalizeCondenseOrder(raw) {
  const list = isList(raw) ? toList(raw) : DEFAULT_CONDENSE_ORDER;
  const out = [];
  for (let i = 0; i < list.length; i++) {
    const ct = canonicalType(list[i]);
    if (ct !== "" && ct !== "decor" && !out.includes(ct)) out.push(ct);
  }
  return out;
}
