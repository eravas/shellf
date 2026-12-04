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
import { deflateSync } from "node:zlib";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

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

function crc32(buf) {
  let c, crc = 0xffffffff;
  for (const b of buf) {
    c = (crc ^ b) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

export function png() {
  const raw = Buffer.alloc(N * (1 + 4 * N));
  for (let y = 0; y < N; y++) {
    raw[y * (1 + 4 * N)] = 0;   // filter: none
    for (let x = 0; x < N; x++) raw[y * (1 + 4 * N) + 1 + 4 * x + 3] = alphaAt(x, y);   // RGB stay 0
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(N, 0); ihdr.writeUInt32BE(N, 4);
  ihdr[8] = 8; ihdr[9] = 6;     // 8-bit RGBA
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}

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
