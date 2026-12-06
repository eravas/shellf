#!/usr/bin/env node
// Generates presentation/common/shadow.png, the 9-slice drop shadow for in-bar expansion
// (Stage 10c), so the asset is reproducible and reviewable as code:
//   node scripts/gen-shadow.mjs           write it
//   node scripts/gen-shadow.mjs --check   exit 1 if the committed file differs (static.sh)
// The image: black, alpha falling off as a gaussian from the panel's edge, R px wide on each
// side around a 2 px opaque-panel core. Used as a BorderImage with border R on every side and
// drawn R px larger than the panel, so the corners stay round and the edges stretch.
// Size: (2R + 2)² px; decoded RGBA, (2·16 + 2)² · 4 = 4624 bytes.
import { readFileSync, writeFileSync } from "node:fs";
import { encodePng } from "./lib/png.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const R = 16;              // the blur radius = the 9-slice border
const SIGMA = R / 2.5;
const PEAK = 0.45;                // alpha at the panel's edge
const N = 2 * R + 2;
const OUT = join(dirname(fileURLToPath(import.meta.url)), "../presentation/common/shadow.png");

// Distance from the panel (a 2×2 square in the middle), per pixel centre.
function alphaAt(x, y) {
  const cx = Math.max(0, Math.abs(x + 0.5 - N / 2) - 1);
  const cy = Math.max(0, Math.abs(y + 0.5 - N / 2) - 1);
  const d = Math.hypot(cx, cy);
  return Math.round(255 * PEAK * Math.exp(-(d * d) / (2 * SIGMA * SIGMA)) * Math.max(0, 1 - d / R));
}

export function png() {
  return encodePng(N, N, (x, y) => [0, 0, 0, alphaAt(x, y)]);   // RGB stay 0
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const want = png();
  if (process.argv.includes("--check")) {
    let have = null;
    try { have = readFileSync(OUT); } catch {}
    if (!have || !have.equals(want)) { console.log("presentation/common/shadow.png is out of date: run node scripts/gen-shadow.mjs"); process.exit(1); }
    console.log(`shadow.png current (${N}x${N}, ${want.length} bytes)`);
  } else {
    writeFileSync(OUT, want);
    console.log(`wrote presentation/common/shadow.png (${N}x${N}, ${want.length} bytes)`);
  }
}
