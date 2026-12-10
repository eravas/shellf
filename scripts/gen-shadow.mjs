#!/usr/bin/env node
// Generates presentation/common/shadow.png, the 9-slice drop shadow for in-bar expansion,
// from presentation/ui/tokens.json (shadow.contact + shadow.ambient).
//   node scripts/gen-shadow.mjs           write it
//   node scripts/gen-shadow.mjs --check   exit 1 if the committed image differs (static.sh);
//                                         compares pixels: zlib versions compress differently
import { readFileSync, writeFileSync } from "node:fs";
import { encodePng, rawPixels } from "./lib/png.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseColor } from "../presentation/ui/tokens.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const TOKENS_PATH = join(ROOT, "presentation/ui/tokens.json");
const OUT = join(ROOT, "presentation/common/shadow.png");

function erfc(x) {
  const z = Math.abs(x), t = 1 / (1 + 0.3275911 * z);
  const y = t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429)))) * Math.exp(-z * z);
  return x >= 0 ? y : 2 - y;
}

export function png(tokensPath = TOKENS_PATH) {
  const raw = JSON.parse(readFileSync(tokensPath, "utf8"));
  const layers = [raw.shadow.contact, raw.shadow.ambient];
  const R = Math.max(...layers.map((l) => l.blur + Math.abs(l.y)));
  const N = 2 * R + 2;
  const col = parseColor(raw.schemes.light.color.well);
  const L = 10000;
  const edge = (p, off, sigma) => {
    const q = p < R ? p : p < R + 2 ? R + L / 2 : p + L - 2;
    const lo = R + off, hi = R + L + off;
    if (sigma <= 0) return q >= lo && q < hi ? 1 : 0;
    const s = sigma * Math.SQRT2;
    return 0.5 * erfc((lo - q) / s) * 0.5 * erfc((q - hi) / s);
  };
  return {
    N,
    R,
    bytes: encodePng(N, N, (x, y) => {
      let keep = 1;
      for (const l of layers) {
        const sg = l.blur / 2;
        const fx = edge(x + 0.5, 0, sg), fy = edge(y + 0.5, l.y, sg);
        keep *= 1 - l.alpha * fx * fy;
      }
      return [col.r, col.g, col.b, Math.round(255 * (1 - keep))];
    }),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { N, bytes: want } = png();
  if (process.argv.includes("--check")) {
    let have = null;
    try { have = readFileSync(OUT); } catch {}
    if (!have || !rawPixels(have).equals(rawPixels(want))) { console.log("presentation/common/shadow.png is out of date: run node scripts/gen-shadow.mjs"); process.exit(1); }
    console.log(`shadow.png current (${N}x${N}, ${want.length} bytes)`);
  } else {
    writeFileSync(OUT, want);
    console.log(`wrote presentation/common/shadow.png (${N}x${N}, ${want.length} bytes)`);
  }
}
