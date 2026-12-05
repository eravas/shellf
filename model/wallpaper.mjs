// Pure: the wallpaper switcher's rules (WallpaperModel.qml). Images are the files in one
// folder ($XDG_CONFIG_HOME/shellf/wallpapers by default); awww (awww-daemon) displays them.
// Node-tested (tests/model/wallpaper.test.mjs).

// What counts as an image: by extension, the formats awww's decoder reads (0.12.1). A file
// awww can't read anyway shows up as the switcher's lastError, not as a silent blank.
export const IMAGE_EXT = ["png", "jpg", "jpeg", "webp", "gif", "bmp", "tif", "tiff", "tga", "pnm", "ppm", "pgm", "pbm", "qoi", "avif", "farbfeld", "ff"];
export const NAME_FILTERS = IMAGE_EXT.map((e) => `*.${e}`);

export function isImage(name) {
  if (typeof name !== "string" || name === "" || name.startsWith(".")) return false;
  const dot = name.lastIndexOf(".");
  return dot > 0 && IMAGE_EXT.includes(name.slice(dot + 1).toLowerCase());
}

// "By name": case-insensitive, runs of digits compared as numbers (wall2 before wall10),
// then the plain string order so the result never depends on the locale.
export function naturalCompare(a, b) {
  const re = /(\d+)|(\D+)/g;
  const pa = String(a).toLowerCase().match(re) ?? [], pb = String(b).toLowerCase().match(re) ?? [];
  for (let i = 0; i < Math.min(pa.length, pb.length); i++) {
    const x = pa[i], y = pb[i];
    const nx = /^\d/.test(x), ny = /^\d/.test(y);
    if (nx && ny) {
      const d = Number(x) - Number(y);
      if (d !== 0) return d;
      if (x.length !== y.length) return x.length - y.length;   // 07 vs 7: fewer leading zeros first
    } else if (x !== y) return x < y ? -1 : 1;
  }
  if (pa.length !== pb.length) return pa.length - pb.length;
  return a < b ? -1 : a > b ? 1 : 0;
}

export function sortImages(names) {
  return (names ?? []).filter(isImage).slice().sort(naturalCompare);
}

// The selection: the saved one while it is still in the folder, else the first by name.
export function choose(images, saved) {
  if (images.includes(saved)) return saved;
  return images.length > 0 ? images[0] : "";
}

export function joinPath(dir, name) {
  return dir.endsWith("/") ? dir + name : `${dir}/${name}`;
}

// The folder: SHELLF_WALLPAPER_DIR (tests), else config wallpaper.dir if set (a leading ~ is
// $HOME), else $XDG_CONFIG_HOME/shellf/wallpapers, else $HOME/.config/shellf/wallpapers.
export function resolveDir(configured, env) {
  const home = env.HOME ?? "";
  if (env.SHELLF_WALLPAPER_DIR) return env.SHELLF_WALLPAPER_DIR;
  if (typeof configured === "string" && configured !== "") {
    if (configured === "~") return home;
    return configured.startsWith("~/") ? home + configured.slice(1) : configured;
  }
  const base = env.XDG_CONFIG_HOME || `${home}/.config`;
  return `${base}/shellf/wallpapers`;
}

// `awww img` for one image. transition: awww's --transition-type; durationMs → seconds;
// resize: crop | fit | stretch | no. `--` so a name starting with "-" stays a path.
export function imgArgv(path, cfg) {
  return ["awww", "img", "--transition-type", cfg.transition, "--transition-duration", String(cfg.durationMs / 1000),
    "--resize", cfg.resize, "--", path];
}

// Plain black fallback when the wallpapers folder has no images yet.
export function clearArgv() {
  return ["awww", "clear", "000000"];
}

// `awww query`, one line per output:
//   ": eDP-1: 1920x1080, scale: 1, currently displaying: image: /path/to/x.jpg"
//   ": HEADLESS-1: 1280x720, scale: 1, currently displaying: color: 000000"
// → [{ output, image, color }] (image "" when it shows a colour). null when nothing parses.
export function parseQuery(text) {
  const out = [];
  for (const line of String(text ?? "").split("\n")) {
    const m = line.match(/^:?\s*([^:\s][^:]*):\s.*currently displaying:\s*(image|color):\s*(.*)$/);
    if (m) out.push({ output: m[1].trim(), image: m[2] === "image" ? m[3].trim() : "", color: m[2] === "color" ? m[3].trim() : "" });
  }
  return out.length > 0 ? out : null;
}

// Every output already shows `path`: nothing to send (a shellf restart replays no transition).
export function showing(outputs, path) {
  return Array.isArray(outputs) && outputs.length > 0 && outputs.every((o) => o.image === path);
}

// Every output already shows solid `color` (e.g. "000000" / "000000ff").
export function showingColor(outputs, color) {
  const want = String(color ?? "").toLowerCase();
  return Array.isArray(outputs) && outputs.length > 0 && outputs.every((o) => o.image === "" && (o.color || "").toLowerCase().startsWith(want));
}

// The saved selection ($XDG_STATE_HOME/shellf/wallpaper.json).
export function stateText(current) {
  return JSON.stringify({ version: 1, current }) + "\n";
}
export function parseState(text) {
  try {
    const v = JSON.parse(text);
    return v && typeof v.current === "string" ? v.current : "";
  } catch (e) {
    return "";
  }
}

// What awww's failure means, for the contract.
export function describeFailure(r) {
  const text = `${r.err ?? ""} ${r.out ?? ""}`;
  if (r.code === 127 && /not installed/.test(text)) return "awww is not installed";   // lib/Command's guard
  if (r.timedOut) return "awww: no answer in time";
  if (/Socket file .* not found|Make sure awww-daemon is running/.test(text)) return "awww-daemon is not running";
  return `awww: ${(r.err || r.out || `exit ${r.code}`).trim().split("\n")[0]}`;
}
