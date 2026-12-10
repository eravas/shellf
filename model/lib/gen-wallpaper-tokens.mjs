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
//   --harmony <mode>   wallpaper-pair (default) | equilateral | monochrome
//   --monochrome       Shorthand for --harmony monochrome (primary-hue tinted monochrome + harmonized semantics)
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

function maxInGamutC(L, H) {
  const cL = clamp01(L);
  let lo = 0, hi = 0.37;
  for (let i = 0; i < 18; i++) {
    const mid = (lo + hi) / 2;
    const lab = oklchToOklab(cL, mid, H);
    if (inGamut(oklabToLinearRgb(lab.L, lab.a, lab.b))) lo = mid;
    else hi = mid;
  }
  return lo;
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

// Extract perceptual OKLCH chromatic peaks via 24-bin hue histogram + background atmosphere hue.
// Unlike whole-image k-means, chromatic binning preserves vibrant accents (e.g. a bright pool or
// lantern) instead of averaging them into surrounding neutral shadows, and scores visual salience
// by chroma^2.2 * bounded area * hue-contrast against the dominant background.
function extractChromaticPeaks(pixels) {
  const n = pixels.length;
  if (n === 0) throw new Error("Empty image pixel buffer.");

  // 1. Dominant background atmosphere hue (area-weighted circular mean over mid/low-chroma pixels)
  let bgX = 0, bgY = 0;
  const allLabs = [];
  const bins = Array.from({ length: 24 }, () => ({
    count: 0, wSum: 0, hx: 0, hy: 0, sumL: 0, chromas: [],
  }));

  for (let i = 0; i < n; i++) {
    const [r, g, b] = pixels[i];
    const lab = rgbToOklab(r, g, b);
    allLabs.push(lab);
    const ch = oklabToOklch(lab);

    // Background atmosphere favors broader low-to-mid chroma surfaces
    const bgW = ch.C < 0.14 ? 0.3 + ch.C * 2.0 : 0.15;
    const rad = (ch.H * Math.PI) / 180;
    bgX += Math.cos(rad) * bgW;
    bgY += Math.sin(rad) * bgW;

    // Chromatic histogram ignores near-neutral grays and extreme black/white clipping
    if (ch.C >= 0.055 && ch.L >= 0.14 && ch.L <= 0.90) {
      const bi = Math.floor(wrapHue(ch.H) / 15) % 24;
      const w = Math.pow(ch.C, 2.2);
      const bin = bins[bi];
      bin.count++;
      bin.wSum += w;
      bin.hx += Math.cos(rad) * w;
      bin.hy += Math.sin(rad) * w;
      bin.sumL += ch.L * w;
      bin.chromas.push(ch.C);
    }
  }

  const bgHue = Math.hypot(bgX, bgY) < 1e-5 ? 60 : wrapHue((Math.atan2(bgY, bgX) * 180) / Math.PI);

  // Convert populated bins to raw peaks with 85th-percentile chroma
  const rawPeaks = [];
  for (let i = 0; i < 24; i++) {
    const b = bins[i];
    if (b.count < Math.max(8, n * 0.0025)) continue;
    b.chromas.sort((a, c) => a - c);
    const p85C = b.chromas[Math.min(b.chromas.length - 1, Math.floor(b.chromas.length * 0.85))];
    rawPeaks.push({
      H: wrapHue((Math.atan2(b.hy, b.hx) * 180) / Math.PI),
      L: b.sumL / b.wSum,
      C: p85C,
      area: b.count / n,
      wSum: b.wSum,
    });
  }

  // Merge neighboring peaks within 26° into unified chromatic clusters
  rawPeaks.sort((a, b) => b.wSum - a.wSum);
  const merged = [];
  for (const p of rawPeaks) {
    const near = merged.find((m) => hueDist(m.H, p.H) <= 26);
    if (near) {
      const totW = near.wSum + p.wSum;
      const dH = signedHueDelta(near.H, p.H);
      near.H = wrapHue(near.H + dH * (p.wSum / totW));
      near.L = (near.L * near.wSum + p.L * p.wSum) / totW;
      near.C = Math.max(near.C, p.C);
      near.area += p.area;
      near.wSum = totW;
    } else {
      merged.push({ ...p });
    }
  }

  // Score visual salience: vibrant chroma + bounded area + pop against background hue
  for (const m of merged) {
    const bgPop = 0.65 + 0.85 * (hueDist(m.H, bgHue) / 180);
    m.salience = Math.pow(m.C, 2.2) * Math.pow(Math.min(m.area, 0.16), 0.35) * bgPop;
  }
  merged.sort((a, b) => b.salience - a.salience);

  // Sample actual black & white poles (bottom 4% darkest, top 4% brightest)
  allLabs.sort((a, b) => a.L - b.L);
  const poleCount = Math.max(12, Math.floor(n * 0.04));
  const avgPole = (slice) => {
    let sL = 0, sA = 0, sB = 0;
    for (const x of slice) { sL += x.L; sA += x.a; sB += x.b; }
    const lab = { L: sL / slice.length, a: sA / slice.length, b: sB / slice.length };
    return { ...oklabToOklch(lab), hex: rgbToHex(oklchToRgb(lab.L, Math.hypot(lab.a, lab.b), wrapHue((Math.atan2(lab.b, lab.a) * 180) / Math.PI))) };
  };
  const darkPole = avgPole(allLabs.slice(0, poleCount));
  const lightPole = avgPole(allLabs.slice(n - poleCount));
  const sampledBlack = darkPole.L <= 0.24 ? darkPole : null;
  const sampledWhite = lightPole.L >= 0.78 ? lightPole : null;

  return { bgHue, peaks: merged, sampledBlack, sampledWhite };
}

// ---------------------------------------------------------------------------
// 4. Semantic Corridors & Color-Theory Derivation Engine
// ---------------------------------------------------------------------------
const LOCKED_CORRIDORS = {
  critical: { min: 345, max: 25,  baseH: 358, darkL: 0.66, lightL: 0.48, minC: 0.20 },
  ok:       { min: 138, max: 165, baseH: 150, darkL: 0.78, lightL: 0.47, minC: 0.17 },
  warn:     { min: 72,  max: 90,  baseH: 82,  darkL: 0.80, lightL: 0.58, minC: 0.19, lightArc: { min: 64, max: 76 }, lightMinRatio: 3.8 },
  notice:   { min: 245, max: 272, baseH: 262, darkL: 0.69, lightL: 0.48, minC: 0.19 },
  magic:    { min: 295, max: 325, baseH: 308, darkL: 0.73, lightL: 0.47, minC: 0.20 },
  info:     { min: 175, max: 205, baseH: 186, darkL: 0.77, lightL: 0.47, minC: 0.15 },
};

function inCorridor(h, { min, max }) {
  const hh = wrapHue(h);
  return min <= max ? hh >= min && hh <= max : hh >= min || hh <= max;
}

function clampToCorridor(h, { min, max }) {
  if (inCorridor(h, { min, max })) return wrapHue(h);
  return hueDist(h, min) <= hueDist(h, max) ? min : max;
}

function deriveSeeds(extracted, overrides = {}) {
  const { bgHue: imgBgHue, peaks, sampledBlack = null, sampledWhite = null } = extracted;
  const bgHue = overrides.bgHex
    ? oklabToOklch(rgbToOklab(...Object.values(hexToRgb(overrides.bgHex)))).H
    : imgBgHue;

  let accentSeed;
  if (overrides.seedHex) {
    accentSeed = oklabToOklch(rgbToOklab(...Object.values(hexToRgb(overrides.seedHex))));
  } else if (peaks[0] && peaks[0].C >= 0.055) {
    accentSeed = peaks[0];
  } else {
    accentSeed = { L: 0.67, C: 0.19, H: 42 };
  }

  // Second distinct chromatic peak in the wallpaper (at least 55° from hero accent)
  const secondarySeed = peaks.find((p) => p.C >= 0.06 && hueDist(p.H, accentSeed.H) >= 55) || null;

  // Perceptual vibrancy curve: real daylight photos peak around C=0.09-0.14; lift gently into
  // crisp UI chroma [0.15, 0.22] while keeping genuinely monochrome images restrained.
  const peakC = peaks.length > 0 ? Math.max(...peaks.slice(0, 3).map((p) => p.C)) : (overrides.seedHex ? accentSeed.C : 0);
  const isAchromatic = !overrides.seedHex && peakC < 0.045;
  const moodChroma = isAchromatic ? 0.17 : Math.max(0.15, Math.min(0.22, 0.115 + peakC * 0.65));

  return { bgHue, accentSeed, secondarySeed, moodChroma, isAchromatic, sampledBlack, sampledWhite };
}

function computeAltHue(accentH, secondarySeed, harmony) {
  if (harmony === "wallpaper-pair" && secondarySeed) {
    return secondarySeed.H;
  }
  // Equilateral Triad (±120°): used directly in `equilateral` mode and as fallback for `wallpaper-pair`
  const t1 = wrapHue(accentH + 120);
  const t2 = wrapHue(accentH - 120);
  const scoreTriad = (h) => {
    const warnClear = Math.min(45, hueDist(h, 82));
    const critClear = Math.min(45, hueDist(h, 358));
    const secBonus = secondarySeed ? Math.max(0, 35 - hueDist(h, secondarySeed.H) * 0.25) : 0;
    return warnClear * 1.3 + critClear * 1.1 + secBonus;
  };
  return scoreTriad(t1) >= scoreTriad(t2) ? t1 : t2;
}

// Perceptual Helmholtz-Kohlrausch / olive-mud avoidance for mid-dark surface fills:
// - Sunlit foliage averages ~105°-129° in OKLCH; at mid/low L (0.46-0.62) that renders as murky
//   olive-khaki (#737300). Gently nudging into [134°, 142°] preserves a crisp botanical leaf green.
// - True yellows (84°-105°) at mid/low L turn brown-mustard; lifting L to bright gold keeps them clean.
function polishSurfaceFill(H, L) {
  const h = wrapHue(H);
  if (L < 0.66) {
    if (h >= 105 && h <= 134) {
      return { H: 136 + ((h - 105) / 29) * 8, L };
    }
    if (h >= 84 && h < 105) {
      return { H: h, L: 0.78 };
    }
  } else if (h >= 108 && h <= 137) {
    // High-L greens/yellow-greens peak in sRGB gamut around H=140-144°, L=0.77-0.80
    return { H: 138 + ((h - 108) / 29) * 6, L: Math.max(L, 0.77) };
  }
  return { H: h, L };
}

// sRGB's gamut cusp sits higher in Lightness for yellow/green/cyan (L≈0.78-0.84) than for
// red/blue/magenta (L≈0.65-0.70). Adapting dark-mode accent L prevents dull/compressed greens.
function accentTargetL(H, isDark) {
  const h = wrapHue(H);
  if (!isDark) {
    const dBlue = hueDist(h, 264);
    const drop = dBlue < 40 ? 0.05 * Math.cos((dBlue / 40) * (Math.PI / 2)) : 0;
    return 0.56 - drop;
  }
  const dGreen = hueDist(h, 134);
  const lift = dGreen < 75 ? 0.09 * Math.cos((dGreen / 75) * (Math.PI / 2)) : 0;
  const dBlue = hueDist(h, 264);
  const blueDrop = dBlue < 35 ? 0.04 * Math.cos((dBlue / 35) * (Math.PI / 2)) : 0;
  return 0.70 + lift - blueDrop;
}

function compensateBlueAbney(H) {
  const h = wrapHue(H);
  const d = hueDist(h, 265);
  return d < 20 ? h - 4 * Math.cos((d / 20) * (Math.PI / 2)) : h;
}

// Collision-aware fallback for `critical`:
// Keeps `accent` untouched when a wallpaper's hero color is pink/red/coral, and instead moves
// `critical` to the candidate furthest from `accent` (and `alt`).
// Tier 1 stays inside the extended Red/Scarlet/Crimson family (preserving Foot ANSI Red).
// Tier 2 activates only when `accent` sits dead-center in pure red and picks the highest-separation
// urgency fallback (hazard orange-red or deep magenta-crimson).
// 3-anchor orthogonal hue shifting:
// Uses { anchor, anchor + 90°, anchor - 90° } (the peak hue plus its perpendicular diameter)
// and pulls each semantic base hue toward its nearest anchor with a cosine-tapered weight so
// there is zero discontinuity at the 90° midpoint, then clamps inside the semantic corridor.
// Equilateral 3-anchor hue shifting ({ anchor, anchor + 120°, anchor - 120° }):
// Every hue on the wheel sits <= 60° from an anchor. Weight fades smoothly to 0 at 60°.
function triadicShiftHue(baseH, anchorH, maxDeg = 9) {
  const anchors = [wrapHue(anchorH), wrapHue(anchorH + 120), wrapHue(anchorH - 120)];
  let best = anchors[0], bestDist = 360;
  for (const a of anchors) {
    const d = hueDist(baseH, a);
    if (d < bestDist) { bestDist = d; best = a; }
  }
  const delta = signedHueDelta(baseH, best);
  const weight = Math.max(0, Math.cos((Math.min(60, Math.abs(delta)) * 1.5 * Math.PI) / 180));
  const shift = Math.max(-maxDeg, Math.min(maxDeg, delta * 0.28 * weight));
  return baseH + shift;
}

function resolveCriticalHue(initialH, accentH, altH) {
  const MIN_SEP = 28;
  if (hueDist(initialH, accentH) >= MIN_SEP) {
    return { H: initialH, fallback: null };
  }

  const scoreCandidate = (h) => {
    const dAcc = hueDist(h, accentH);
    const dAlt = hueDist(h, altH);
    return Math.min(dAcc, dAlt * 0.85) + dAcc * 0.25;
  };

  // Tier 1: opposite ends of the Red corridor (fiery scarlet 28° vs deep crimson 345°)
  const tier1 = [
    { H: 28,  label: "scarlet fallback" },
    { H: 345, label: "crimson fallback" },
  ].sort((a, b) => scoreCandidate(b.H) - scoreCandidate(a.H));

  if (hueDist(tier1[0].H, accentH) >= MIN_SEP) {
    return { H: tier1[0].H, fallback: tier1[0].label };
  }

  // Tier 2: accent is dead-center red -> pick furthest high-urgency fallback from accent & alt
  const tier2 = [
    { H: 46,  label: "hazard-orange fallback" },
    { H: 332, label: "crimson-magenta fallback" },
    { H: 28,  label: "scarlet fallback" },
    { H: 345, label: "crimson fallback" },
  ].sort((a, b) => scoreCandidate(b.H) - scoreCandidate(a.H));

  return { H: tier2[0].H, fallback: tier2[0].label };
}

function buildScheme(mode, peaks, seeds, harmony) {
  const isDark = mode === "dark";
  const { bgHue, accentSeed, secondarySeed, moodChroma, isAchromatic, sampledBlack, sampledWhite } = seeds;
  const isMono = harmony === "monochrome" || isAchromatic;
  const monoPrimaryH = peaks.length > 0 ? accentSeed.H : bgHue;
  const neutralHue = isMono ? monoPrimaryH : bgHue;
  const tintC = isMono ? 0.0035 : Math.max(0.005, Math.min(0.013, moodChroma * 0.06));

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
  const monoDarkH = isMono && sampledBlack ? sampledBlack.H : neutralHue;
  const monoDarkC = isMono && sampledBlack ? Math.min(0.008, sampledBlack.C) : tintC;
  const monoLightH = isMono && sampledWhite ? sampledWhite.H : neutralHue;
  const monoLightC = isMono && sampledWhite ? Math.min(0.008, sampledWhite.C) : tintC;

  for (const [k, L] of Object.entries(neutralL)) {
    if (isMono) {
      const isDarkTone = L < 0.50;
      let targetL = L;
      if (k === "well" && sampledBlack) targetL = Math.max(0.04, Math.min(0.14, sampledBlack.L));
      if (k === "ground" && isDark && sampledBlack) targetL = Math.max(0.08, Math.min(0.18, sampledBlack.L + 0.035));
      if (k === "ground" && !isDark && sampledWhite) targetL = Math.max(0.89, Math.min(0.955, sampledWhite.L - 0.025));
      if (k === "surface" && !isDark && sampledWhite) targetL = Math.max(0.92, Math.min(0.985, sampledWhite.L));
      const h = isDarkTone ? monoDarkH : monoLightH;
      const c = isDarkTone ? monoDarkC : monoLightC;
      out[k] = oklchToHex(targetL, c, h);
    } else {
      const c = k === "ink" || k === "wellInk" ? tintC * 0.4 : tintC;
      out[k] = oklchToHex(L, c, neutralHue);
    }
  }

  const groundRgb = hexToRgb(out.ground);
  const surfaceRgb = hexToRgb(out.surface);
  const darkInkRgb = hexToRgb("#191715");
  const lightInkRgb = hexToRgb("#F3F3F0");
  const textDir = isDark ? 1 : -1;
  const monoDarkInk = sampledBlack ? oklchToRgb(Math.min(0.16, Math.max(0.06, sampledBlack.L)), monoDarkC, monoDarkH) : hexToRgb("#141414");
  const monoLightInk = sampledWhite ? oklchToRgb(Math.max(0.90, Math.min(0.97, sampledWhite.L)), monoLightC, monoLightH) : hexToRgb("#F5F5F5");

  const inkH = isMono ? (isDark ? monoLightH : monoDarkH) : neutralHue;
  const inkC = isMono ? (isDark ? monoLightC : monoDarkC) : tintC * 0.4;
  const inkStartL = isMono && isDark && sampledWhite ? Math.max(0.91, Math.min(0.97, sampledWhite.L)) : (isMono && !isDark && sampledBlack ? Math.max(0.08, Math.min(0.20, sampledBlack.L)) : neutralL.ink);
  out.ink = rgbToHex(solveContrastL(inkStartL, inkC, inkH, surfaceRgb, 7.0, textDir).rgb);
  out.wellInk = isMono && sampledWhite ? rgbToHex(monoLightInk) : out.wellInk;
  out.inkMuted = rgbToHex(solveContrastL(neutralL.inkMuted, isMono ? (isDark ? monoLightC : monoDarkC) : tintC, inkH, surfaceRgb, 4.5, textDir).rgb);

  let altH = 0;
  const sources = {};

  if (isMono) {
    // True black-and-white base pulled barely toward primary hue (C=0.0035-0.007),
    // paired with vivid, hue-harmonized chromatic semantic/ANSI colors.
    altH = monoPrimaryH;
    const accStartL = isDark ? (sampledWhite ? Math.max(0.88, Math.min(0.95, sampledWhite.L)) : 0.90) : (sampledBlack ? Math.max(0.12, Math.min(0.24, sampledBlack.L)) : 0.22);
    const accPair = solveFillAndInk(accStartL, isDark ? Math.max(monoLightC, 0.005) : Math.max(monoDarkC, 0.005), isDark ? monoLightH : monoDarkH, monoDarkInk, monoLightInk, 4.5);
    out.accent = accPair.fillHex;
    out.accentInk = accPair.inkHex;

    const altStartL = isDark ? Math.max(0.84, accStartL - 0.035) : Math.min(0.28, accStartL + 0.045);
    const altPair = solveFillAndInk(altStartL, isDark ? Math.max(monoLightC, 0.005) : Math.max(monoDarkC, 0.005), isDark ? monoLightH : monoDarkH, monoDarkInk, monoLightInk, 4.5);
    out.alt = altPair.fillHex;
    out.altInk = altPair.inkHex;

    for (const [name, spec] of Object.entries(LOCKED_CORRIDORS)) {
      const activeCorridor = !isDark && spec.lightArc ? spec.lightArc : spec;
      const baseH = !isDark && spec.lightArc ? (spec.lightArc.min + spec.lightArc.max) / 2 : spec.baseH;
      const H = clampToCorridor(triadicShiftHue(baseH, monoPrimaryH, 10), activeCorridor);
      const C = Math.max(spec.minC, Math.min(0.24, moodChroma * 1.15));
      const startL = isDark ? spec.darkL : spec.lightL;
      const minRatio = !isDark && spec.lightMinRatio ? spec.lightMinRatio : 4.5;
      const solved = solveContrastL(startL, C, H, groundRgb, minRatio, textDir);
      out[name] = rgbToHex(solved.rgb);
      sources[name] = `mono-shifted (H=${Math.round(H)}°)`;
      if (name === "critical") {
        const critPair = solveFillAndInk(solved.L, C, H, darkInkRgb, hexToRgb("#FFFFFF"), 4.5);
        out.critical = critPair.fillHex;
        out.criticalInk = critPair.inkHex;
      }
    }
  } else {
    // Free wallpaper-driven `accent` (gamut-cusp lightness + proportional gamut chroma)
    const baseAccH = compensateBlueAbney(accentSeed.H);
    const accPol = polishSurfaceFill(baseAccH, accentTargetL(baseAccH, isDark));
    const accC = Math.min(maxInGamutC(accPol.L, accPol.H) * 0.94, Math.max(0.18, moodChroma * 1.24));
    const accPair = solveFillAndInk(accPol.L, accC, accPol.H, darkInkRgb, lightInkRgb, 4.5);
    out.accent = accPair.fillHex;
    out.accentInk = accPair.inkHex;

    // Free wallpaper-pair / harmonic `alt`
    const rawAltH = computeAltHue(accentSeed.H, secondarySeed, harmony);
    const altPol = polishSurfaceFill(rawAltH, isDark ? 0.56 : 0.48);
    altH = altPol.H;
    const altC = Math.max(0.16, Math.min(0.22, moodChroma * 1.10));
    const altPair = solveFillAndInk(altPol.L, altC, altH, darkInkRgb, lightInkRgb, 4.5);
    out.alt = altPair.fillHex;
    out.altInk = altPair.inkHex;

    // Hue-locked semantic tokens
    for (const [name, spec] of Object.entries(LOCKED_CORRIDORS)) {
      const activeCorridor = !isDark && spec.lightArc ? spec.lightArc : spec;
      const baseH = !isDark && spec.lightArc ? (spec.lightArc.min + spec.lightArc.max) / 2 : spec.baseH;
      const match = peaks
        .filter((p) => p.C >= 0.055 && inCorridor(p.H, activeCorridor))
        .sort((a, b) => b.salience - a.salience)[0];

      let H;
      if (match) {
        H = clampToCorridor(match.H, activeCorridor);
        sources[name] = `pulled (H=${Math.round(H)}°)`;
      } else {
        H = clampToCorridor(triadicShiftHue(baseH, accPol.H, 9), activeCorridor);
        sources[name] = `synthesized (H=${Math.round(H)}°)`;
      }

      let critFallback = null;
      if (name === "critical") {
        const res = resolveCriticalHue(H, accPol.H, altH);
        H = res.H;
        critFallback = res.fallback;
        if (critFallback) sources[name] = `${critFallback} (H=${Math.round(H)}°)`;
      }

      const C = Math.max(spec.minC, Math.min(0.24, moodChroma * 1.15));
      const startL = name === "critical" && critFallback && isDark ? 0.60 : (isDark ? spec.darkL : spec.lightL);
      const minRatio = !isDark && spec.lightMinRatio ? spec.lightMinRatio : 4.5;
      const solved = solveContrastL(startL, C, H, groundRgb, minRatio, textDir);
      out[name] = rgbToHex(solved.rgb);

      if (name === "critical") {
        const critPair = solveFillAndInk(solved.L, C, H, darkInkRgb, hexToRgb("#FFFFFF"), 4.5);
        out.critical = critPair.fillHex;
        out.criticalInk = critPair.inkHex;
      }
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
  const args = { image: null, harmony: "wallpaper-pair", tokens: null, write: false, json: false, seed: null, bg: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--help" || a === "-h") {
      console.log(
        "Usage: node gen-wallpaper-tokens.mjs <wallpaper-image> [--harmony wallpaper-pair|split-comp|complementary|triadic|analogous|monochrome] [--monochrome] [--tokens path] [--write] [--json]"
      );
      process.exit(0);
    } else if (a === "--harmony") args.harmony = argv[++i];
    else if (a === "--monochrome" || a === "--mono") args.harmony = "monochrome";
    else if (a === "--tokens") args.tokens = argv[++i];
    else if (a === "--write") args.write = true;
    else if (a === "--json") args.json = true;
    else if (a === "--seed") args.seed = argv[++i];
    else if (a === "--bg") args.bg = argv[++i];
    else if (!a.startsWith("-")) args.image = a;
    else throw new Error(`Unknown option: ${a}`);
  }
  const validHarmonies = ["wallpaper-pair", "equilateral", "monochrome"];
  if (!validHarmonies.includes(args.harmony)) {
    throw new Error(`Invalid --harmony "${args.harmony}". Expected: ${validHarmonies.join(", ")}`);
  }
  if (!args.image && !args.seed && args.harmony !== "monochrome") {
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
  const extracted = args.image ? extractChromaticPeaks(decodeWallpaperPixels(args.image)) : { bgHue: 60, peaks: [] };
  const seeds = deriveSeeds(extracted, { seedHex: args.seed, bgHex: args.bg });

  const dark = buildScheme("dark", extracted.peaks, seeds, args.harmony);
  const light = buildScheme("light", extracted.peaks, seeds, args.harmony);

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