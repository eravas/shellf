#!/usr/bin/env node
// Derives shellf's 21 semantic colours, light and dark, from a wallpaper (docs/palette.md).
//
//   gen-wallpaper-tokens.mjs <image> [options]                   show them
//   gen-wallpaper-tokens.mjs <image> --write --tokens <path>     put them into that tokens.json
//   gen-wallpaper-tokens.mjs <image> --save                      start a theme of your own from them
//   gen-wallpaper-tokens.mjs --seed "#3A7D44" --bg "#1B2420"     without a picture
//
// A theme of your own: <name>-tokens.json beside <name>.<ext> is used as it is, nothing is derived.
//
//   --save             write the derived colours to that file, unless there is one
//   --auto             derive them although there is one (so do --save, --seed and --bg)
//   --harmony <rule>   wallpaper-pair (default): alt is the picture's second colour; equilateral: a third
//                      of the wheel from accent; monochrome (or --monochrome): black, white and state colours
//   --tokens <path>    the tokens.json to write (or $SHELLF_TOKENS)
//   --from <path>      start from this tokens.json instead of the one being written, and note in
//                      the result what it was made from (how shellf itself runs this)
//   --json             print the colours as JSON instead of swatches
//   --seed <hex>       the accent to build on; --bg <hex>: the background's hue
//
// Needs no npm packages. Pictures are read by ImageMagick, ffmpeg or python-pillow, whichever is there.

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { HARMONIES, buildPalette, curatedPath, extractChromaticPeaks, fingerprint, hexToRgb, withCurated, withPalette } from "../palette.mjs";

const USAGE_END = 22;   // the last line of the comment above

// ---------------------------------------------------------------------------
// 1. Image pixels
// ---------------------------------------------------------------------------
const DECODERS = [
  ["magick", (p, n) => [`${p}[0]`, "-resize", `${n}x${n}!`, "-colorspace", "sRGB", "-alpha", "off", "-depth", "8", "rgb:-"]],
  ["convert", (p, n) => [`${p}[0]`, "-resize", `${n}x${n}!`, "-colorspace", "sRGB", "-alpha", "off", "-depth", "8", "rgb:-"]],
  ["ffmpeg", (p, n) => ["-v", "error", "-i", `file:${p}`, "-frames:v", "1", "-vf", `scale=${n}:${n}`, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]],
  ["python3", (p, n) => ["-c", `import sys; from PIL import Image; im=Image.open(sys.argv[1]).convert('RGB').resize((${n},${n})); sys.stdout.buffer.write(im.tobytes())`, p]],
];

// The picture as size x size [r, g, b] pixels, by the first program that manages it.
function decodeWallpaperPixels(imagePath, size = 96) {
  const abs = resolve(imagePath);
  if (!existsSync(abs)) throw new Error(`Wallpaper not found: ${abs}`);
  const bytes = size * size * 3;
  let why = "";
  for (const [bin, args] of DECODERS) {
    try {
      const raw = execFileSync(bin, args(abs, size), { maxBuffer: bytes * 2, timeout: 10000, stdio: ["ignore", "pipe", "pipe"] });
      if (raw.length !== bytes) throw new Error(`${raw.length} bytes instead of ${bytes}`);
      const pixels = [];
      for (let i = 0; i < raw.length; i += 3) pixels.push([raw[i], raw[i + 1], raw[i + 2]]);
      return pixels;
    } catch (e) {
      // Not installed: the next one. Pillow missing looks like python failing, and says nothing about the picture.
      if (e.code !== "ENOENT" && !(bin === "python3" && why)) why = `${bin}: ${String(e.stderr || e.message).trim().split("\n").pop()}`;
    }
  }
  throw new Error(why ? `cannot read ${abs} (${why})` : "no image decoder found: install ffmpeg, imagemagick or python-pillow");
}

// ---------------------------------------------------------------------------
// 2. CLI Entrypoint & Pretty Truecolor Preview
// ---------------------------------------------------------------------------
function ansiSwatch(hex) {
  const { r, g, b } = hexToRgb(hex);
  return `\x1b[48;2;${r};${g};${b}m    \x1b[0m`;
}

function parseArgs(argv) {
  const args = { image: null, harmony: "wallpaper-pair", tokens: null, from: null, write: false, save: false, auto: false, json: false, seed: null, bg: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--help" || a === "-h") {
      console.log(readFileSync(fileURLToPath(import.meta.url), "utf8").split("\n").slice(1, USAGE_END).map((l) => l.replace(/^\/\/ ?/, "")).join("\n"));
      process.exit(0);
    } else if (a === "--harmony") args.harmony = argv[++i];
    else if (a === "--monochrome" || a === "--mono") args.harmony = "monochrome";
    else if (a === "--tokens") args.tokens = argv[++i];
    else if (a === "--from") args.from = argv[++i];
    else if (a === "--write") args.write = true;
    else if (a === "--save") args.save = true;
    else if (a === "--auto") args.auto = true;
    else if (a === "--json") args.json = true;
    else if (a === "--seed") args.seed = argv[++i];
    else if (a === "--bg") args.bg = argv[++i];
    else if (!a.startsWith("-")) args.image = a;
    else throw new Error(`Unknown option: ${a}`);
  }
  if (!HARMONIES.includes(args.harmony)) {
    throw new Error(`Invalid --harmony "${args.harmony}". Expected: ${HARMONIES.join(", ")}`);
  }
  if (!args.image && !args.seed && args.harmony !== "monochrome") {
    throw new Error("Provide a wallpaper image path or --seed <hex>. Run with --help for usage.");
  }
  if (args.save && !args.image) throw new Error("--save needs a picture to put the file beside");
  return args;
}

// The file to write: --tokens, else $SHELLF_TOKENS.
function findTokensPath(explicit) {
  const named = explicit || process.env.SHELLF_TOKENS;
  if (!named) throw new Error("needs --tokens <path to tokens.json>");
  const path = resolve(named);
  return existsSync(path) ? realpathSync(path) : path;
}

// Whole or not at all: shellf and Neovim may read the file at any moment.
function writeWhole(path, text) {
  const tmp = `${path}.${process.pid}.new`;
  try {
    writeFileSync(tmp, text, "utf8");
    renameSync(tmp, path);
  } catch (e) {
    rmSync(tmp, { force: true });
    throw new Error(e.code === "EACCES" ? `${path} isn't yours to write (an installed shellf: use \`shellf palette\`)` : `cannot write ${path}: ${e.message}`);
  }
}

// The curated theme beside the picture: { path, text }, or null. One that can't be read is an error, not "none".
function readCurated(image) {
  const path = curatedPath(resolve(image));
  try {
    return { path, text: readFileSync(path, "utf8") };
  } catch (e) {
    if (e.code === "ENOENT") return null;
    throw new Error(`cannot read ${path}: ${e.message}`);
  }
}
function applyCurated(design, curated) {
  try {
    return withCurated(design, JSON.parse(curated.text));
  } catch (e) {
    throw new Error(`${curated.path}: ${e.message}`);
  }
}

function saveCurated(image, schemes) {
  const path = curatedPath(resolve(image));
  try {
    writeFileSync(path, JSON.stringify({ schemes }, null, 2) + "\n", { encoding: "utf8", flag: "wx" });   // never over one
  } catch (e) {
    throw new Error(e.code === "EEXIST" ? `${path} is there already` : `cannot write ${path}: ${e.message}`);
  }
  return path;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.image && !existsSync(resolve(args.image))) throw new Error(`Wallpaper not found: ${resolve(args.image)}`);
  const curated = args.image && !(args.auto || args.save || args.seed || args.bg) ? readCurated(args.image) : null;
  const palette = curated ? null : buildPalette(args.image ? extractChromaticPeaks(decodeWallpaperPixels(args.image)) : null, args.harmony, { seedHex: args.seed, bgHex: args.bg });

  // Only to look at a curated theme needs a tokens.json too: it may leave things out.
  const tokensPath = args.write || (curated && !args.from) ? findTokensPath(args.tokens) : null;
  const design = args.write || curated ? readFileSync(args.from ? resolve(args.from) : tokensPath, "utf8") : "";
  const doc = curated ? applyCurated(JSON.parse(design), curated) : args.write ? withPalette(JSON.parse(design), palette) : null;
  const light = curated ? doc.schemes.light.color : palette.light.color;
  const dark = curated ? doc.schemes.dark.color : palette.dark.color;

  const schemes = { light: { color: light }, dark: { color: dark } };
  const result = curated ? { curated: curated.path, schemes } : {
    harmony: args.harmony,
    seeds: {
      bgHue: Math.round(palette.seeds.bgHue),
      accentHue: Math.round(palette.seeds.accentSeed.H),
      altHue: palette.dark.meta.altHue,
      moodChroma: Number(palette.seeds.moodChroma.toFixed(3)),
    },
    schemes,
  };

  if (args.write) {
    // A copy of the design says what it was made from, so shellf knows when to make it again.
    if (args.from) {
      doc.generated = { image: args.image ? resolve(args.image) : "", harmony: args.harmony, from: fingerprint(design), curated: curated ? fingerprint(curated.text) : "" };
    }
    writeWhole(tokensPath, JSON.stringify(doc, null, 2) + "\n");
    if (!args.json) console.log(`Updated ${tokensPath}`);
  }
  const saved = args.save ? saveCurated(args.image, schemes) : "";

  if (args.json) {
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  if (curated) {
    console.log(`\nGrimoire Wallpaper Tokens · curated: ${curated.path}\n`);
  } else {
    console.log(`\nGrimoire Wallpaper Tokens · harmony=${args.harmony}`);
    console.log(
      `Seeds: bgHue=${result.seeds.bgHue}° · accentHue=${result.seeds.accentHue}° · altHue=${result.seeds.altHue}° · moodChroma=${result.seeds.moodChroma}\n`
    );
  }
  const rule = (k) =>
    curated
      ? "curated"
      : k === "accent" || k === "accentInk"
        ? "free (wallpaper hero)"
        : k === "alt" || k === "altInk"
          ? `free (${args.harmony})`
          : palette.dark.meta.sources[k] || (k === "criticalInk" ? "auto contrast" : "tinted neutral");
  console.log("TOKEN         DARK               LIGHT              RULE");
  console.log("----------------------------------------------------------------------");
  for (const k of Object.keys(dark)) {
    if (k === "transparent") continue;
    console.log(`${k.padEnd(13)} ${ansiSwatch(dark[k])} ${dark[k]}   ${ansiSwatch(light[k])} ${light[k]}   ${rule(k)}`);
  }
  console.log(saved ? `\nSaved ${saved}: edit it, shellf follows\n` : "");
}

try {
  main();
} catch (e) {
  console.error(`gen-wallpaper-tokens: ${e.message}`);
  process.exit(1);
}
