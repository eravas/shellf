import { make, loading, unavailable, action } from "./shape.mjs";

// The wallpaper switcher (awww). Every image in the folder is an option; the default is the
// first by name.
// input (WallpaperModel.value): { status: "loading" | "ready" | "unavailable", error, dir,
//   images: [names, sorted], current, lastError, last }
// States: loading; unavailable (awww missing, its daemon not running); empty (no images: the
// label says so and detail.dir says where to put them); ok (label: the current image's name
// without its extension). A failed switch keeps ok, at level notice, with detail.lastError.
// Actions: retry while unavailable (asks awww again; nothing polls it). setWallpaper per image ({ name }); the current one is disabled ("current"); the
// next one by name is primary (a click on the bar item steps through them).
export function stem(name) {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(0, dot) : name;
}

export function derive(input) {
  if (!input || input.status === "loading") return loading({ images: [] });
  const dir = input.dir ?? "";
  const base = { dir, lastError: input.lastError ?? "", last: input.last ?? null };
  if (input.status === "unavailable") {   // awww missing or its daemon down: say so, offer to ask again
    const u = unavailable(input.error, Object.assign({ images: [], current: "" }, base));
    u.actions = [action("retry", "try again", true, { role: "primary" })];
    return u;
  }
  const names = input.images ?? [];
  if (names.length === 0) return make("empty", "normal", "no wallpapers", Object.assign({ images: [], current: "" }, base));
  const current = names.includes(input.current) ? input.current : names[0];
  const at = names.indexOf(current);
  const next = names[(at + 1) % names.length];
  const join = (n) => dir.endsWith("/") ? dir + n : `${dir}/${n}`;
  const c = make("ok", base.lastError ? "notice" : "normal", stem(current), Object.assign({
    images: names.map((n) => ({ name: n, title: stem(n), path: join(n), current: n === current })),
    current, currentPath: join(current),
  }, base));
  c.actions = names.map((n) => action("setWallpaper", stem(n), n !== current,
    Object.assign({ arg: { name: n }, reason: n === current ? "current" : "" }, n === next && n !== current ? { role: "primary" } : {})));
  return c;
}
