// Pure: where each region of the bar goes, from the layout's groups (skinmanifest.mjs) and
// what each item reports (hidden, length along the bar). Bar.qml uses these as the default
// rects; a skin may replace any of them at runtime (its regions file).
//
// Same rules as the Column the bar used before Stage 10b, so plain doesn't move: a region
// that is hidden or has length 0 takes no room and no gap. `top` stacks down from `padding`,
// `bottom` stacks up from the far end (its last component nearest the edge), `middle` is
// centred on the bar's length.
//   layout: { groups: [{ name, components }] }
//   items:  name → { hidden, length }  (a component without an entry takes no room)
//   o:      { length (the bar's), thickness, padding, gap }
// Returns name → { x, y, width, height, group } for every component in the layout; a hidden
// one gets height 0 at the place it would start.
export function stack(layout, items, o) {
  const out = {};
  const shown = (c) => { const it = items[c]; return !!it && !it.hidden && it.length > 0; };
  const run = (comps) => {
    const rows = [];
    let total = 0;
    for (const c of comps) {
      if (!shown(c)) { rows.push({ c, y: null, h: 0 }); continue; }
      if (rows.some((r) => r.y !== null)) total += o.gap;
      rows.push({ c, y: total, h: items[c].length });
      total += items[c].length;
    }
    return { rows, total };
  };
  for (const g of layout.groups) {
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
    if (up && q.y < r.y && grownAbove > 0) out[n] = Object.assign({}, q, { y: q.y - grownAbove });
    else if (q.y > r.y && grownBelow > 0) out[n] = Object.assign({}, q, { y: q.y + grownBelow });
  }
  const header = Object.assign({}, r, { y });
  out[name] = header;
  return { rects: out, panel: { x: 0, y, width: Math.max(r.width, want.width), height: h }, header };
}

// Between two rects (t 0..1), rounded to whole pixels.
export function lerpRect(a, b, t) {
  const f = (k) => Math.round(a[k] + (b[k] - a[k]) * t);
  return Object.assign({}, b, { x: f("x"), y: f("y"), width: f("width"), height: f("height") });
}
