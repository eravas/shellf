// RESTYLE=<seed>: the same specs against a shell that looks different: every size and colour in
// tokens.json changed, the bar on another edge, the tiles in another order. A spec that fails
// only here depends on looks. Same seed, same look.
import { writeFileSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const SEED = Number(process.env.RESTYLE ?? 0);
let state = SEED * 2654435761 % 4294967296;
const rnd = () => { state = (state * 1664525 + 1013904223) % 4294967296; return state / 4294967296; };
const pick = (list) => list[Math.floor(rnd() * list.length)];

export const EDGE = SEED ? pick(["right", "top", "bottom"]) : "left";

// Motion stays: how long a gauge is held is behaviour, and tests wait for events, not times.
const SIZES = ["space", "bar", "type", "radius", "border"];
function scale(v) {
  if (typeof v === "number") return v <= 1 ? v : Number.isInteger(v) ? Math.max(1, Math.round(v * (0.85 + rnd() * 0.35))) : v * (0.85 + rnd() * 0.35);
  if (Array.isArray(v)) return v.map(scale);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, /rotation|opacity|weight|columns/i.test(k) ? x : scale(x)]));
  return v;
}
function recolour(v) {
  if (typeof v === "string") return /^#[0-9a-fA-F]{6}$/.test(v) ? `#${Array.from({ length: 6 }, () => Math.floor(rnd() * 16).toString(16)).join("")}` : v;
  if (v && typeof v === "object" && !Array.isArray(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, recolour(x)]));
  return v;
}
export function restyledTokens(repo, out) {
  const tk = recolour(JSON.parse(readFileSync(join(repo, "presentation/ui/tokens.json"), "utf8")));
  for (const k of SIZES) if (tk[k]) tk[k] = scale(tk[k]);
  const path = join(out, "tokens-restyled.json");
  writeFileSync(path, JSON.stringify(tk, null, 1));
  return path;
}
export function shuffled(tiles) {
  const a = tiles.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
