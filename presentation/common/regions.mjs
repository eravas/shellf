// Pure: where each region of the bar goes, from the layout's groups and what each item
// reports (hidden, length along the bar).

export const COMPONENTS = [
  "clock", "notifications", "taskbar", "workspace", "layout", "volume", "microphone",
  "brightness", "battery", "network", "bluetooth", "storage", "power", "tray",
  "polkit", "config", "wallpaper",
];

// Default bar layout for Stage 1 (Stage 2 replaces this with config-driven bar.tiles).
export const DEFAULT_LAYOUT = {
  groups: [
    { name: "top", components: ["clock", "workspace", "taskbar", "storage", "tray", "notifications", "layout", "wallpaper", "polkit", "config"], frame: "wrap", gap: null },
    { name: "bottom", components: ["battery", "volume", "microphone", "brightness", "network", "bluetooth", "power"], frame: "overflow", gap: 0 },
  ],
  padding: null,
  gap: null,
};

// Same rules as the Column the bar used before Stage 10b: a region that is hidden or has
// length 0 takes no room and no gap. `top` stacks down from `padding`, `bottom` stacks up
// from the far end (its last component nearest the edge), `middle` is centred on the bar's length.
//   layout: { groups: [{ name, components }] }
//   items:  name -> { hidden, length }  (a component without an entry takes no room)
//   o:      { length (the bar's), thickness, padding, gap }
// Returns name -> { x, y, width, height, group } for every component in the layout; a hidden
// one gets height 0 at the place it would start.
export function stack(layout, items, o) {
  const out = {};
  const shown = (c) => { const it = items[c]; return !!it && !it.hidden && it.length > 0; };
  let gap = o.gap;
  const run = (comps) => {
    const rows = [];
    let total = 0;
    for (const c of comps) {
      if (!shown(c)) { rows.push({ c, y: null, h: 0 }); continue; }
      if (rows.some((r) => r.y !== null)) total += gap;
      rows.push({ c, y: total, h: items[c].length });
      total += items[c].length;
    }
    return { rows, total };
  };
  for (const g of layout.groups) {
    gap = typeof g.gap === "number" ? g.gap : o.gap;   // a group's own gap (Stage 10e)
    const { rows, total } = run(g.components);
    const start = g.name === "top" ? o.padding : g.name === "bottom" ? o.length - o.padding - total : (o.length - total) / 2;
    let last = start;
    for (const r of rows) {
      const y = r.y === null ? last : start + r.y;
      if (r.y !== null) last = y + r.h;
      out[r.c] = { x: 0, y, width: o.thickness, height: r.h, group: g.name };
    }
  }
  return out;
}

// Every component in the layout, in order (top group first as listed).
export function order(layout) {
  return layout.groups.reduce((acc, g) => acc.concat(g.components), []);
}

// In-bar expansion (Stage 10c): `name` opens inside the bar's window. Its region stays its
// own size and becomes the panel's header row; the panel (header + content) is `want.width`
// across and `want.height` along the bar, at most the bar's length less two paddings (then
// the content scrolls).
//   top, middle: the panel hangs down from the region; regions after it in its group move
//                down by what it adds (pushed, possibly off the output).
//   bottom:      the panel grows upward to the region's bottom; regions before it in its
//                group move up by what it adds.
// Either way the panel is then clamped inside [padding, length − padding], so the header
// never leaves the output.
//   rects: stack()'s (or the skin's) collapsed rects; want: { width, height }; o: { length, padding }
// Returns { rects (name → rect, the header's included), panel: { x, y, width, height },
// header: the expanded region's rect }.
export function expand(rects, name, want, o) {
  const r = rects[name];
  const out = Object.assign({}, rects);
  if (!r) return { rects: out, panel: null, header: null };
  const h = Math.max(r.height, Math.min(want.height, o.length - 2 * o.padding));
  const up = r.group === "bottom";
  let y = up ? r.y + r.height - h : r.y;
  y = Math.max(o.padding, Math.min(y, o.length - o.padding - h));
  const grownBelow = y + h - (r.y + r.height);   // > 0: regions below move down
  const grownAbove = r.y - y;                     // > 0: regions above move up
  const comps = Object.keys(rects).filter((n) => n !== name && rects[n].group === r.group);
  for (const n of comps) {
    const q = rects[n];
    if (q.y < r.y && grownAbove > 0) out[n] = Object.assign({}, q, { y: q.y - grownAbove });
    else if (q.y > r.y && grownBelow > 0) out[n] = Object.assign({}, q, { y: q.y + grownBelow });
  }
  const header = Object.assign({}, r, { y });
  out[name] = header;
  // Push colliding other groups out of the way as rigid blocks (offscreen if needed),
  // honoring any frame headroom above a group (e.g. brut's dock cargo strip).
  const gap = typeof o.gap === "number" ? o.gap : (o.padding ?? 0);
  const headroomOf = (g) => (o.headroom && typeof o.headroom[g] === "number" ? o.headroom[g] : 0);
  let gTop = y, gBot = y + h;
  for (const q of Object.values(out)) {
    if (q.group === r.group && q.height > 0) {
      gTop = Math.min(gTop, q.y);
      gBot = Math.max(gBot, q.y + q.height);
    }
  }
  gTop -= headroomOf(r.group);
  const otherGroups = [...new Set(Object.values(rects).map((q) => q.group).filter((g) => g && g !== r.group))];
  for (const og of otherGroups) {
    const ogKeys = Object.keys(rects).filter((n) => rects[n].group === og);
    const shown = ogKeys.map((n) => rects[n]).filter((q) => q.height > 0);
    if (shown.length === 0) continue;
    let oTop = Math.min(...shown.map((q) => q.y)) - headroomOf(og);
    const oBot = Math.max(...shown.map((q) => q.y + q.height));
    if (oBot <= r.y + 0.5) {
      const pushUp = (oBot + gap) - gTop;
      if (pushUp > 0) for (const n of ogKeys) out[n] = Object.assign({}, rects[n], { y: rects[n].y - pushUp });
    } else if (oTop >= r.y + r.height - 0.5) {
      const pushDown = (gBot + gap) - oTop;
      if (pushDown > 0) for (const n of ogKeys) out[n] = Object.assign({}, rects[n], { y: rects[n].y + pushDown });
    }
  }
  // Never expand towards the near screen edge: keep the panel's near edge at least at the
  // region's (or transforming plate's) edge-relative x.
  const px = Math.max(r.x, typeof want.x === "number" ? want.x : r.x);
  return { rects: out, panel: { x: px, y, width: Math.max(r.width, want.width), height: h }, header };
}

// A group's frame (Stage 10d wrap; Stage 10e overflow): the rect behind the group's regions
// as they are now (pushed or expanding included), or null when the group shows nothing.
//   rects: name → rect (edge-relative: x from the bar's edge); group: its name
//   mode:  "wrap"     an expanded region's panel is inside the frame: it grows around it, in
//                     width and length (a module that is a whole panel by itself: workspaces)
//          "overflow" the frame keeps the bar's width (the regions' extent across it) and grows
//                     only along the bar by the panel's span; the panel overflows it sideways
//                     into the widened bar surface (a dock whose rows are single elements)
//   panel: the expanded panel's rect when a region of this group is expanded, else null
// The regions' own movement is expand()'s either way: the row grows inside the group and
// pushes its siblings down (top, middle) or up (bottom).
export function frameRect(rects, group, mode, panel) {
  let u = null;
  for (const r of Object.values(rects)) {
    if (r.group !== group || !(r.height > 0)) continue;
    u = u === null ? { x: r.x, y: r.y, x1: r.x + r.width, y1: r.y + r.height }
      : { x: Math.min(u.x, r.x), y: Math.min(u.y, r.y), x1: Math.max(u.x1, r.x + r.width), y1: Math.max(u.y1, r.y + r.height) };
  }
  if (u !== null && panel) {
    u.y = Math.min(u.y, panel.y);
    u.y1 = Math.max(u.y1, panel.y + panel.height);
    if (mode !== "overflow") { u.x = Math.min(u.x, panel.x); u.x1 = Math.max(u.x1, panel.x + panel.width); }
  }
  return u === null ? null : { x: u.x, y: u.y, width: u.x1 - u.x, height: u.y1 - u.y };
}

// An edge-relative rect placed in a window `windowWidth` wide on the given edge (left: as
// is; right: mirrored, so x counts from the window's right side).
export function onEdge(r, edge, windowWidth) {
  return Object.assign({}, r, { x: edge === "left" ? r.x : windowWidth - r.x - r.width });
}

// Between two rects (t 0..1), rounded to whole pixels.
export function lerpRect(a, b, t) {
  const f = (k) => Math.round(a[k] + (b[k] - a[k]) * t);
  return Object.assign({}, b, { x: f("x"), y: f("y"), width: f("width"), height: f("height") });
}

// The free span along the bar after the top group (Stage 10e; a skin's files.spacer view, e.g.
// brut's decal rail): from the end of the top group's shown regions (else the padding) to the
// start of the next group's (middle if it shows anything, else bottom; else length − padding).
// rects: name → rect as they are now (pushed or expanding included); o: { length, padding }.
// → { y, height } (height ≥ 0).
export function freeSpan(rects, o) {
  const by = (g) => Object.values(rects).filter((r) => r && r.group === g && r.height > 0);
  const top = by("top"), next = by("middle").length > 0 ? by("middle") : by("bottom");
  const y = top.length > 0 ? Math.max(...top.map((r) => r.y + r.height)) : o.padding;
  const end = next.length > 0 ? Math.min(...next.map((r) => r.y)) : o.length - o.padding;
  return { y, height: Math.max(0, end - y) };
}

// A group frame's members (Stage 10e): each shown rect of the group, relative to the frame's
// rect (fr, from frameRect) → name → { x, y, width, height }. A frame view draws around part
// of its group with it (brut's dock monolith stops above the power button).
export function membersIn(rects, group, fr) {
  const out = {};
  if (!fr) return out;
  for (const [n, r] of Object.entries(rects)) if (r && r.group === group && r.height > 0) out[n] = { x: r.x - fr.x, y: r.y - fr.y, width: r.width, height: r.height };
  return out;
}
