// What must hold for *any* bar, whatever is on it and however it looks. These rules stand in for
// every expectation about a particular layout, so a new arrangement or look needs no change here.
import { ok, same } from "./core.mjs";
import { key, screen, usable } from "./world.mjs";
import { bar, panel } from "./shell.mjs";

// Known and open: Plate.qml's body measures itself against the old orientation for a moment while
// the edge flips live, and QML sometimes says so. The layout it settles on is what the rules check.
export const FLIP = /Plate\.qml\[\d+:\d+\]: Binding loop detected for property "(width|height)"/;

// A clock that never turns: a minute passing must not look like a panel moving the bar.
export const STILL = { clock: { format: "'12:34'", dateFormat: "'Mon 1 Jan'" } };

export const PANELS = ["clock", "workspace", "notifications", "storage", "layout", "config", "battery", "network", "bluetooth", "power"];
const on = (r, s) => r.x >= -0.5 && r.y >= -0.5 && r.x + r.width <= s.width + 0.5 && r.y + r.height <= s.height + 0.5;
const overlap = (a, b) => Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > 0.5 && Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > 0.5;
const geometry = (d) => bar(d).regions.map((r) => JSON.stringify([r.name, r.tileId, r.x, r.y, r.width, r.height, r.hidden, r.opacity]));

// Room is kept for the bar on its edge and nowhere else, so windows neither hide under it nor lose space.
export function reserved(edge) {
  const s = screen(), u = usable();
  const gaps = { left: u.x - s.x, top: u.y - s.y, right: s.x + s.width - u.x - u.width, bottom: s.y + s.height - u.y - u.height };
  ok(Object.entries(gaps).every(([k, v]) => (k === edge ? v > 0 : v === 0)), `space is reserved on the ${edge} edge only`, gaps);
}
export function laidOut(d) {
  const s = screen(), shown = bar(d).tiles.filter((x) => !x.hidden && x.width > 0 && x.height > 0);
  ok(shown.length > 0, "something is on the bar");
  const off = shown.filter((x) => !on(x, s)), hit = shown.flatMap((a, i) => shown.slice(i + 1).filter((b) => overlap(a, b)).map((b) => `${a.type}/${b.type}`));
  ok(off.length === 0, "every tile is on the screen", off);
  ok(hit.length === 0, "no two tiles overlap", hit);
}
export async function opensAndCloses(s, name) {
  const before = geometry(await s.settled());
  const d = await s.open(name);
  ok(on(panel(d).panel, screen()), `${name}'s panel is on the screen`, panel(d).panel);
  await key("Escape");
  await s.closed();
  const after = geometry(await s.settled());
  same(after.filter((r) => !before.includes(r)), [], `modules not where they were before ${name} opened (was ${before.filter((r) => !after.includes(r))})`);
}
