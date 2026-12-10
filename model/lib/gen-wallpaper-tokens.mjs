#!/usr/bin/env node
// gen-wallpaper-tokens.mjs
// Programmatically derives shellf's 21 semantic color tokens (Light & Dark schemes)
// from any wallpaper image using OKLab/OKLCH clustering, color-theory harmonies,
// hue-corridor clamping for semantic/ANSI-mapped tokens, and WCAG 2.1 contrast solving.
//
// Zero npm dependencies. Image decoding uses whichever local tool is installed:
//   ImageMagick (`magick` / `convert`) -> `ffmpeg` -> `python3` (Pillow)
//
// Usage:
//   node gen-wallpaper-tokens.mjs <wallpaper-image> [options]
//   node gen-wallpaper-tokens.mjs --seed "#3A7D44" --bg "#1B2420" [options]
//
// Options:
//   --harmony <mode>   split-comp (default) | complementary | triadic | analogous
//   --tokens <path>    Path to shellf presentation/ui/tokens.json
//   --write            Write updated schemes.light.color & schemes.dark.color to tokens.json
//   --json             Emit raw generated JSON to stdout (no ANSI preview)
//   --seed <hex>       Override hero accent seed (skips image decoding if --bg also given)
//   --bg <hex>         Override background atmosphere hue seed
//   --help             Show usage

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

// ---------------------------------------------------------------------------
// 1. OKLab / OKLCH Color Math (Björn Ottosson, 2020)
// ---------------------------------------------------------------------------
function srgbToLinear(c) {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}
function linearToSrgb(c) {
  return c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
}
function clamp01(x) {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}
function wrapHue(h) {
  return ((h % 360) + 360) % 360;
}
function hueDist(a, b) {
  const d = Math.abs(wrapHue(a) - wrapHue(b));
  return d > 180 ? 360 - d : d;
}
function signedHueDelta(from, to) {
  let d = wrapHue(to) - wrapHue(from);
  if (d > 180) d -= 360;
  if (d < -180) d += 360;
  return d;
}

function rgbToOklab(r, g, b) {
  const lr = srgbToLinear(r / 255);
  const lg = srgbToLinear(g / 255);
  const lb = srgbToLinear(b / 255);

  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);

  return {
    L: 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
    a: 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
    b: 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s,
  };
}

function oklabToLinearRgb(L, a, b) {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.2914855480 * b;

  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;

  return {
    r: +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    g: -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    b: -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s,
  };
}

function oklabToOklch({ L, a, b }) {
  const C = Math.hypot(a, b);
  const H = C < 1e-6 ? 0 : wrapHue((Math.atan2(b, a) * 180) / Math.PI);
  return { L, C, H };
}

function oklchToOklab(L, C, H) {
  const rad = (wrapHue(H) * Math.PI) / 180;
  return { L, a: C * Math.cos(rad), b: C * Math.sin(rad) };
}

function inGamut({ r, g, b }) {
  const eps = 1e-5;
  return r >= -eps && r <= 1 + eps && g >= -eps && g <= 1 + eps && b >= -eps && b <= 1 + eps;
}

// Gamut-map OKLCH -> sRGB by reducing Chroma C while strictly preserving L and H.
function oklchToRgb(L, C, H) {
  const clampedL = clamp01(L);
  let lin = oklabToLinearRgb(clampedL, ...Object.values(oklchToOklab(clampedL, C, H)).slice(1));
  if (!inGamut(lin)) {
    let lo = 0;
    let hi = C;
    for (let i = 0; i < 18; i++) {
      const mid = (lo + hi) / 2;
      const lab = oklchToOklab(clampedL, mid, H);
      const test = oklabToLinearRgb(lab.L, lab.a, lab.b);
      if (inGamut(test)) lo = mid;
      else hi = mid;
    }
    const lab = oklchToOklab(clampedL, lo, H);
    lin = oklabToLinearRgb(lab.L, lab.a, lab.b);
  }
  return {
    r: Math.round(clamp01(linearToSrgb(clamp01(lin.r))) * 255),
    g: Math.round(clamp01(linearToSrgb(clamp01(lin.g))) * 255),
    b: Math.round(clamp01(linearToSrgb(clamp01(lin.b))) * 255),
  };
}

function rgbToHex({ r, g, b }) {
  const h = (n) => n.toString(16).padStart(2, "0").toUpperCase();
  return `#${h(r)}${h(g)}${h(b)}`;
}

function hexToRgb(hex) {
  const clean = hex.trim().replace(/^#/, "");
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) throw new Error(`Invalid hex color: ${hex}`);
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16),
  };
}

function oklchToHex(L, C, H) {
  return rgbToHex(oklchToRgb(L, C, H));
}

// ---------------------------------------------------------------------------
// 2. WCAG 2.1 Relative Luminance & Contrast Solver
// ---------------------------------------------------------------------------
function relativeLuminance({ r, g, b }) {
  return 0.2126 * srgbToLinear(r / 255) + 0.7152 * srgbToLinear(g / 255) + 0.0722 * srgbToLinear(b / 255);
}

function contrastRatio(rgbA, rgbB) {
  const l1 = relativeLuminance(rgbA);
  const l2 = relativeLuminance(rgbB);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

// Adjust Lightness L (keeping H strictly fixed) until contrast against bgRgb >= minRatio.
function solveContrastL(startL, C, H, bgRgb, minRatio, direction) {
  const initial = oklchToRgb(startL, C, H);
  if (contrastRatio(initial, bgRgb) >= minRatio) return { L: startL, rgb: initial };

  let lo = direction > 0 ? startL : 0.05;
  let hi = direction > 0 ? 0.98 : startL;
  let bestL = direction > 0 ? hi : lo;

  for (let i = 0; i < 20; i++) {
    const mid = (lo + hi) / 2;
    const ratio = contrastRatio(oklchToRgb(mid, C, H), bgRgb);
    if (ratio >= minRatio) {
      bestL = mid;
      if (direction > 0) hi = mid;
      else lo = mid;
    } else {
      if (direction > 0) lo = mid;
      else hi = mid;
    }
  }
  return { L: bestL, rgb: oklchToRgb(bestL, C, H) };
}

// Choose best ink (dark vs light) on a saturated fill, nudging fill L if needed.
function solveFillAndInk(targetL, C, H, darkInkRgb, lightInkRgb, minRatio = 4.5) {
  const fillRgb = oklchToRgb(targetL, C, H);
  const cDark = contrastRatio(fillRgb, darkInkRgb);
  const cLight = contrastRatio(fillRgb, lightInkRgb);
  if (Math.max(cDark, cLight) >= minRatio) {
    return {
      fillHex: rgbToHex(fillRgb),
      inkHex: cDark >= cLight ? rgbToHex(darkInkRgb) : rgbToHex(lightInkRgb),
    };
  }
  // Nudge fill lightness away from the better ink until >= minRatio
  const useLight = cLight >= cDark;
  const solved = solveContrastL(targetL, C, H, useLight ? lightInkRgb : darkInkRgb, minRatio, useLight ? -1 : 1);
  return {
    fillHex: rgbToHex(solved.rgb),
    inkHex: useLight ? rgbToHex(lightInkRgb) : rgbToHex(darkInkRgb),
  };
}

// ---------------------------------------------------------------------------
// 3. Image Pixel Extraction (Zero npm deps; auto-detects magick/ffmpeg/python3)
// ---------------------------------------------------------------------------
function hasBin(bin) {
  try {
    execFileSync("which", [bin], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

function decodeWallpaperPixels(imagePath, size = 96) {
  const abs = resolve(imagePath);
  if (!existsSync(abs)) throw new Error(`Wallpaper not found: ${abs}`);

  let raw = null;
  if (hasBin("magick")) {
    raw = execFileSync("magick", [abs, "-resize", `${size}x${size}!`, "-colorspace", "sRGB", "-depth", "8", "rgb:-"], {
      maxBuffer: size * size * 4 + 4096,
    });
  } else if (hasBin("convert")) {
    raw = execFileSync("convert", [abs, "-resize", `${size}x${size}!`, "-colorspace", "sRGB", "-depth", "8", "rgb:-"], {
      maxBuffer: size * size * 4 + 4096,
    });
  } else if (hasBin("ffmpeg")) {
    raw = execFileSync(
      "ffmpeg",
      ["-v", "error", "-i", abs, "-vf", `scale=${size}:${size}`, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
      { maxBuffer: size * size * 4 + 4096 }
    );
  } else if (hasBin("python3")) {
    raw = execFileSync(
      "python3",
      [
        "-c",
        `import sys; from PIL import Image; im=Image.open(sys.argv[1]).convert('RGB').resize((${size},${size})); sys.stdout.buffer.write(im.tobytes())`,
        abs,
      ],
      { maxBuffer: size * size * 4 + 4096 }
    );
  } else {
    throw new Error("No image decoder found. Install imagemagick, ffmpeg, or python-pillow.");
  }

  const pixels = [];
  for (let i = 0; i + 2 < raw.length; i += 3) {
    pixels.push([raw[i], raw[i + 1], raw[i + 2]]);
  }
  return pixels;
}

// Deterministic k-means++ clustering in OKLab space.
function clusterWallpaper(pixels, k = 14) {
  const labs = pixels.map(([r, g, b]) => rgbToOklab(r, g, b));
  const n = labs.length;
  if (n === 0) throw new Error("Empty image pixel buffer.");

  // Deterministic seed: start with pixel closest to median lightness
  const centroids = [labs[Math.floor(n / 2)]];
  while (centroids.length < Math.min(k, n)) {
    let bestIdx = 0;
    let bestDist = -1;
    for (let i = 0; i < n; i++) {
      let minD = Infinity;
      for (const c of centroids) {
        const dL = labs[i].L - c.L;
        const da = labs[i].a - c.a;
        const db = labs[i].b - c.b;
        const d = dL * dL + da * da + db * db;
        if (d < minD) minD = d;
      }
      if (minD > bestDist) {
        bestDist = minD;
        bestIdx = i;
      }
    }
    centroids.push({ ...labs[bestIdx] });
  }

  const counts = new Array(centroids.length).fill(0);
  for (let iter = 0; iter < 12; iter++) {
    const sumL = new Array(centroids.length).fill(0);
    const sumA = new Array(centroids.length).fill(0);
    const sumB = new Array(centroids.length).fill(0);
    counts.fill(0);

    for (let i = 0; i < n; i++) {
      const p = labs[i];
      let best = 0;
      let bestD = Infinity;
      for (let j = 0; j < centroids.length; j++) {
        const c = centroids[j];
        const d = (p.L - c.L) ** 2 + (p.a - c.a) ** 2 + (p.b - c.b) ** 2;
        if (d < bestD) {
          bestD = d;
          best = j;
        }
      }
      sumL[best] += p.L;
      sumA[best] += p.a;
      sumB[best] += p.b;
      counts[best]++;
    }
    for (let j = 0; j < centroids.length; j++) {
      if (counts[j] > 0) {
        centroids[j] = { L: sumL[j] / counts[j], a: sumA[j] / counts[j], b: sumB[j] / counts[j] };
      }
    }
  }

  return centroids
    .map((lab, j) => ({
      ...oklabToOklch(lab),
      area: counts[j] / n,
    }))
    .filter((c) => c.area > 0.002)
    .sort((a, b) => b.area - a.area);
}

// ---------------------------------------------------------------------------
// 4. Semantic Corridors & Color-Theory Derivation Engine
// ---------------------------------------------------------------------------
// Locked semantic tokens (also provide 1-to-1 hue-faithful backing for Foot ANSI):
//   critical -> Red, ok -> Green, warn -> Yellow/Amber,
//   notice -> Blue, magic -> Purple/Magenta, info -> Cyan/Teal
const LOCKED_CORRIDORS = {
  critical: { min: 345, max: 25,  baseH: 358, darkL: 0.65, lightL: 0.48, minC: 0.17 },
  ok:       { min: 135, max: 165, baseH: 148, darkL: 0.78, lightL: 0.47, minC: 0.11 },
  warn:     { min: 75,  max: 105, baseH: 88,  darkL: 0.80, lightL: 0.50, minC: 0.13 },
  notice:   { min: 245, max: 272, baseH: 262, darkL: 0.68, lightL: 0.48, minC: 0.16 },
  magic:    { min: 295, max: 325, baseH: 308, darkL: 0.72, lightL: 0.47, minC: 0.17 },
  info:     { min: 175, max: 205, baseH: 186, darkL: 0.76, lightL: 0.47, minC: 0.11 },
};

function inCorridor(h, { min, max }) {
  const hh = wrapHue(h);
  return min <= max ? hh >= min && hh <= max : hh >= min || hh <= max;
}

function clampToCorridor(h, { min, max }) {
  if (inCorridor(h, { min, max })) return wrapHue(h);
  return hueDist(h, min) <= hueDist(h, max) ? min : max;
}

function deriveSeeds(clusters, overrides = {}) {
  // 1. Dominant background atmosphere hue (area-weighted circular mean)
  let bgX = 0;
  let bgY = 0;
  for (const c of clusters) {
    const w = c.area * (0.35 + Math.min(c.C, 0.12));
    const rad = (c.H * Math.PI) / 180;
    bgX += Math.cos(rad) * w;
    bgY += Math.sin(rad) * w;
  }
  const bgHue = overrides.bgHex
    ? oklabToOklch(rgbToOklab(...Object.values(hexToRgb(overrides.bgHex)))).H
    : Math.hypot(bgX, bgY) < 1e-5
      ? 60
      : wrapHue((Math.atan2(bgY, bgX) * 180) / Math.PI);

  // 2. Hero accent cluster (unrestricted hue: chroma^1.4 * sqrt(area) * mid-lightness preference)
  const scored = clusters
    .map((c) => ({
      ...c,
      score: Math.pow(Math.max(0, c.C - 0.03), 1.4) * Math.sqrt(c.area) * (1 - Math.abs(c.L - 0.56)),
    }))
    .sort((a, b) => b.score - a.score);

  let accentSeed;
  if (overrides.seedHex) {
    accentSeed = oklabToOklch(rgbToOklab(...Object.values(hexToRgb(overrides.seedHex))));
  } else if (scored[0] && scored[0].C >= 0.045) {
    accentSeed = scored[0];
  } else {
    // Monochrome wallpaper fallback: warm Grimoire vermilion
    accentSeed = { L: 0.67, C: 0.19, H: 42 };
  }

  // 3. Optional secondary distinct accent cluster (deltaH >= 45 deg)
  const secondarySeed = scored.find((c) => c.C >= 0.05 && hueDist(c.H, accentSeed.H) >= 45) || null;

  // 4. Wallpaper chroma mood (median chroma of chromatic clusters, clamped to [0.09, 0.21])
  const chromas = clusters.filter((c) => c.C >= 0.04).map((c) => c.C).sort((a, b) => a - b);
  const rawMood = chromas.length > 0 ? chromas[Math.floor(chromas.length / 2)] : accentSeed.C;
  const moodChroma = Math.max(0.09, Math.min(0.21, rawMood));

  return { bgHue, accentSeed, secondarySeed, moodChroma };
}

function computeAltHue(accentH, secondarySeed, harmony) {
  if (harmony === "complementary") return wrapHue(accentH + 180);
  if (harmony === "triadic") return wrapHue(accentH + 120);
  if (harmony === "analogous") return wrapHue(accentH + 35);

  // Default: split-complementary (+150° vs +210°).
  // Prefer branch closer to wallpaper's natural secondary color; otherwise pick branch
  // with cleaner separation from critical (358°) and magic (308°).
  const b1 = wrapHue(accentH + 150);
  const b2 = wrapHue(accentH + 210);
  if (secondarySeed) {
    return hueDist(b1, secondarySeed.H) <= hueDist(b2, secondarySeed.H) ? b1 : b2;
  }
  const sep1 = Math.min(hueDist(b1, 358), hueDist(b1, 308));
  const sep2 = Math.min(hueDist(b2, 358), hueDist(b2, 308));
  return sep1 >= sep2 ? b1 : b2;
}

function buildScheme(mode, clusters, seeds, harmony) {
  const isDark = mode === "dark";
  const { bgHue, accentSeed, secondarySeed, moodChroma } = seeds;
  const tintC = Math.max(0.004, Math.min(0.013, moodChroma * 0.065));

  // 1. Tinted neutral surface & ink ladder (fixed perceptual lightness, subtle bgHue tint)
  const neutralL = isDark
    ? {
        well: 0.14, ground: 0.175, recess: 0.195, surface: 0.225,
        line: 0.305, frame: 0.35, inkGhost: 0.52, inkMuted: 0.68,
        ink: 0.96, wellInk: 0.96,
      }
    : {
        well: 0.19, ground: 0.935, recess: 0.895, surface: 0.962,
        line: 0.82, frame: 0.72, inkGhost: 0.66, inkMuted: 0.49,
        ink: 0.20, wellInk: 0.96,
      };

  const out = {};
  for (const [k, L] of Object.entries(neutralL)) {
    const c = k === "ink" || k === "wellInk" ? tintC * 0.4 : tintC;
    out[k] = oklchToHex(L, c, bgHue);
  }

  const groundRgb = hexToRgb(out.ground);
  const surfaceRgb = hexToRgb(out.surface);
  const darkInkRgb = hexToRgb("#191715");
  const lightInkRgb = hexToRgb("#F3F3F0");
  const textDir = isDark ? 1 : -1;

  // Enforce ink >= 7.0:1 and inkMuted >= 4.5:1 on surface
  out.ink = rgbToHex(solveContrastL(neutralL.ink, tintC * 0.4, bgHue, surfaceRgb, 7.0, textDir).rgb);
  out.inkMuted = rgbToHex(solveContrastL(neutralL.inkMuted, tintC, bgHue, surfaceRgb, 4.5, textDir).rgb);

  // 2. Free wallpaper-driven `accent` + auto-contrast `accentInk`
  const accC = Math.max(0.13, Math.min(0.23, Math.max(accentSeed.C, moodChroma * 1.15)));
  const accL = isDark ? 0.69 : 0.60;
  const accPair = solveFillAndInk(accL, accC, accentSeed.H, darkInkRgb, lightInkRgb, 4.5);
  out.accent = accPair.fillHex;
  out.accentInk = accPair.inkHex;

  // 3. Free color-theory harmonic `alt` + auto-contrast `altInk`
  const altH = computeAltHue(accentSeed.H, secondarySeed, harmony);
  const altC = Math.max(0.15, Math.min(0.23, moodChroma * 1.2));
  const altL = isDark ? 0.54 : 0.50;
  const altPair = solveFillAndInk(altL, altC, altH, darkInkRgb, lightInkRgb, 4.5);
  out.alt = altPair.fillHex;
  out.altInk = altPair.inkHex;

  // 4. Hue-locked semantic tokens (pull from wallpaper if in-corridor, else synthesize at moodChroma)
  const sources = {};
  for (const [name, spec] of Object.entries(LOCKED_CORRIDORS)) {
    const match = clusters
      .filter((c) => c.C >= 0.05 && inCorridor(c.H, spec))
      .sort((a, b) => b.C * Math.sqrt(b.area) - a.C * Math.sqrt(a.area))[0];

    let H;
    if (match) {
      H = clampToCorridor(match.H, spec);
      sources[name] = `pulled (H=${Math.round(H)}°)`;
    } else {
      // Gentle ±8° temperature pull toward wallpaper bgHue, strictly clamped inside corridor
      const nudge = Math.max(-8, Math.min(8, signedHueDelta(spec.baseH, bgHue) * 0.2));
      H = clampToCorridor(spec.baseH + nudge, spec);
      sources[name] = `synthesized (H=${Math.round(H)}°)`;
    }

    const C = Math.max(spec.minC, Math.min(0.22, moodChroma * 1.1));
    const startL = isDark ? spec.darkL : spec.lightL;
    const solved = solveContrastL(startL, C, H, groundRgb, 4.5, textDir);
    out[name] = rgbToHex(solved.rgb);

    if (name === "critical") {
      const critPair = solveFillAndInk(solved.L, C, H, darkInkRgb, hexToRgb("#FFFFFF"), 4.5);
      out.critical = critPair.fillHex;
      out.criticalInk = critPair.inkHex;
    }
  }

  out.transparent = "#00000000";
  return { color: out, meta: { altHue: Math.round(altH), sources } };
}

// ---------------------------------------------------------------------------
// 5. CLI Entrypoint & Pretty Truecolor Preview
// ---------------------------------------------------------------------------
function ansiSwatch(hex) {
  const { r, g, b } = hexToRgb(hex);
  return `\x1b[48;2;${r};${g};${b}m    \x1b[0m`;
}

function parseArgs(argv) {
  const args = { image: null, harmony: "split-comp", tokens: null, write: false, json: false, seed: null, bg: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--help" || a === "-h") {
      console.log(
        "Usage: node gen-wallpaper-tokens.mjs <wallpaper-image> [--harmony split-comp|complementary|triadic|analogous] [--tokens path] [--write] [--json]"
      );
      process.exit(0);
    } else if (a === "--harmony") args.harmony = argv[++i];
    else if (a === "--tokens") args.tokens = argv[++i];
    else if (a === "--write") args.write = true;
    else if (a === "--json") args.json = true;
    else if (a === "--seed") args.seed = argv[++i];
    else if (a === "--bg") args.bg = argv[++i];
    else if (!a.startsWith("-")) args.image = a;
    else throw new Error(`Unknown option: ${a}`);
  }
  const validHarmonies = ["split-comp", "complementary", "triadic", "analogous"];
  if (!validHarmonies.includes(args.harmony)) {
    throw new Error(`Invalid --harmony "${args.harmony}". Expected: ${validHarmonies.join(", ")}`);
  }
  if (!args.image && !args.seed) {
    throw new Error("Provide a wallpaper image path or --seed <hex>. Run with --help for usage.");
  }
  return args;
}

function findTokensPath(explicit) {
  if (explicit) return resolve(explicit);
  const candidates = [
    process.env.SHELLF_TOKENS,
    resolve("presentation/ui/tokens.json"),
    join(homedir(), ".config/quickshell/shellf/presentation/ui/tokens.json"),
    join(homedir(), "src/shellf/presentation/ui/tokens.json"),
  ].filter(Boolean);
  return candidates.find((p) => existsSync(p)) || null;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const clusters = args.image ? clusterWallpaper(decodeWallpaperPixels(args.image)) : [];
  const seeds = deriveSeeds(clusters, { seedHex: args.seed, bgHex: args.bg });

  const dark = buildScheme("dark", clusters, seeds, args.harmony);
  const light = buildScheme("light", clusters, seeds, args.harmony);

  const result = {
    harmony: args.harmony,
    seeds: {
      bgHue: Math.round(seeds.bgHue),
      accentHue: Math.round(seeds.accentSeed.H),
      altHue: dark.meta.altHue,
      moodChroma: Number(seeds.moodChroma.toFixed(3)),
    },
    schemes: {
      light: { color: light.color },
      dark: { color: dark.color },
    },
  };

  if (args.write) {
    const tokensPath = findTokensPath(args.tokens);
    if (!tokensPath) throw new Error("Could not locate tokens.json. Pass --tokens <path>.");
    const doc = JSON.parse(readFileSync(tokensPath, "utf8"));
    doc.schemes.light.color = light.color;
    doc.schemes.dark.color = dark.color;
    writeFileSync(tokensPath, JSON.stringify(doc, null, 2) + "\n", "utf8");
    if (!args.json) console.error(`Updated ${tokensPath}`);
  }

  if (args.json) {
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  console.log(`\nGrimoire Wallpaper Tokens · harmony=${args.harmony}`);
  console.log(
    `Seeds: bgHue=${result.seeds.bgHue}° · accentHue=${result.seeds.accentHue}° · altHue=${result.seeds.altHue}° · moodChroma=${result.seeds.moodChroma}\n`
  );
  console.log("TOKEN         DARK               LIGHT              RULE");
  console.log("----------------------------------------------------------------------");
  for (const k of Object.keys(dark.color)) {
    if (k === "transparent") continue;
    const rule =
      k === "accent" || k === "accentInk"
        ? "free (wallpaper hero)"
        : k === "alt" || k === "altInk"
          ? `free (${args.harmony})`
          : dark.meta.sources[k] || (k === "criticalInk" ? "auto contrast" : "tinted neutral");
    console.log(
      `${k.padEnd(13)} ${ansiSwatch(dark.color[k])} ${dark.color[k]}   ${ansiSwatch(light.color[k])} ${light.color[k]}   ${rule}`
    );
  }
  console.log("");
}

main();