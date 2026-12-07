// Pure: unified tile layout and collapsible-decor expansion reflow along the bar.

export const COMPONENTS = [
  "clock", "notifications", "taskbar", "workspace", "layout", "volume", "microphone",
  "brightness", "battery", "network", "bluetooth", "storage", "power", "theme", "tray",
  "polkit", "config", "wallpaper",
];

// Allocate vertical (or length-axis) rects for `tiles`: non-decor tiles take their reported
// length, hidden ones take 0, and `decor` tiles share remaining space by weight before
// collapsing cleanly without leaving double gaps.
export function layoutTiles(tiles, reported, o) {
  const out = {};
  const list = Array.isArray(tiles) ? tiles : [];
  const gap = typeof o.gap === "number" ? o.gap : 0;
  const padding = typeof o.padding === "number" ? o.padding : 0;
  const avail = Math.max(0, (o.length || 0) - 2 * padding);

  const isVisMod = (t) => {
    if (!t || t.decor) return false;
    const it = reported ? reported[t.id] : null;
    return !!it && !it.hidden && it.length > 0;
  };

  let visModCount = 0;
  let sumModLen = 0;
  const decorIndices = [];
  for (let i = 0; i < list.length; i++) {
    const t = list[i];
    if (t.decor) decorIndices.push(i);
    else if (isVisMod(t)) {
      visModCount++;
      sumModLen += reported[t.id].length;
    }
  }

  const fixedModules = sumModLen + Math.max(0, visModCount - 1) * gap;
  const decorRoom = Math.max(0, avail - fixedModules);
  const decorAlloc = {};

  if (decorIndices.length > 0) {
    let minSum = 0;
    let weightSum = 0;
    for (const i of decorIndices) {
      const t = list[i];
      minSum += Math.max(0, t.minLength || 0);
      weightSum += t.weight > 0 ? t.weight : 1;
    }
    const extra = Math.max(0, decorRoom - minSum);
    const minScale = minSum > decorRoom && minSum > 0 ? decorRoom / minSum : 1;
    let used = 0;
    for (let k = 0; k < decorIndices.length; k++) {
      const i = decorIndices[k];
      const t = list[i];
      const baseMin = Math.round(Math.max(0, t.minLength || 0) * minScale);
      const w = t.weight > 0 ? t.weight : 1;
      const share = k === decorIndices.length - 1
        ? Math.max(0, extra - used)
        : Math.round(extra * (w / weightSum));
      used += share;
      decorAlloc[t.id] = baseMin + share;
    }
  }

  let y = padding;
  for (let i = 0; i < list.length; i++) {
    const t = list[i];
    if (t.decor) {
      const alloc = decorAlloc[t.id] ?? 0;
      const padGap = visModCount > 0 ? gap : (list.slice(i + 1).some((x) => x.decor) ? gap : 0);
      const height = Math.max(0, alloc - padGap);
      out[t.id] = {
        id: t.id, x: 0, y, width: o.thickness, height,
        alloc, padGap, decor: true, hidden: height <= 0,
      };
      y += alloc;
    } else if (isVisMod(t)) {
      const h = reported[t.id].length;
      out[t.id] = {
        id: t.id, x: 0, y, width: o.thickness, height: h,
        alloc: 0, padGap: 0, decor: false, hidden: false,
      };
      y += h + gap;
    } else {
      out[t.id] = {
        id: t.id, x: 0, y, width: o.thickness, height: 0,
        alloc: 0, padGap: 0, decor: false, hidden: true,
      };
    }
  }
  return out;
}

// Expand `targetId` (or a sub-item within it via `want.subY`/`want.subHeight`) inside the bar.
// Collapses reachable `decor` tiles on primary side first, then opposite side, and shifts
// non-decor tiles only once all usable decor space is exhausted.
export function expandTiles(tiles, base, targetId, want, o) {
  const list = Array.isArray(tiles) ? tiles : [];
  const out = {};
  for (const k of Object.keys(base || {})) out[k] = Object.assign({}, base[k]);
  const padding = typeof o.padding === "number" ? o.padding : 0;
  const length = o.length || 0;
  const avail = Math.max(0, length - 2 * padding);

  const idx = list.findIndex((t) => t.id === targetId);
  const tr = idx >= 0 ? base[targetId] : null;
  if (!tr) {
    const h = Math.max(0, Math.min(want.height || 0, avail));
    const x = typeof want.x === "number" ? want.x : 0;
    return {
      rects: out,
      panel: { x, y: padding, width: Math.max(0, want.width || 0), height: h },
      header: null, delta: 0, growUp: 0, growDown: 0,
    };
  }

  const hasSub = typeof want.subY === "number" && typeof want.subHeight === "number";
  const anchorY = hasSub ? tr.y + want.subY : tr.y;
  const anchorH = hasSub ? want.subHeight : tr.height;
  const panelH = Math.max(anchorH, Math.min(want.height || anchorH, avail));
  const delta = Math.max(0, panelH - anchorH);

  let capAbove = 0;
  let capBelow = 0;
  for (let i = 0; i < list.length; i++) {
    const r = base[list[i].id];
    if (!list[i].decor || !r) continue;
    if (i < idx) capAbove += r.alloc || 0;
    else if (i > idx) capBelow += r.alloc || 0;
  }

  const growUp = capAbove > 0 && capBelow === 0 ? true
    : capBelow > 0 && capAbove === 0 ? false
    : (anchorY + anchorH / 2) > (length / 2);

  const maxPanelUp = Math.max(0, anchorY - padding);
  const maxPanelDown = Math.max(0, (length - padding) - (anchorY + anchorH));
  let growUpAmt = 0;
  let growDownAmt = 0;
  let rem = delta;
  const remUp = () => Math.max(0, maxPanelUp - growUpAmt);
  const remDown = () => Math.max(0, maxPanelDown - growDownAmt);

  if (rem > 0) {
    const take = growUp ? Math.min(rem, capAbove, remUp()) : Math.min(rem, capBelow, remDown());
    if (growUp) growUpAmt += take; else growDownAmt += take;
    rem -= take;
  }
  if (rem > 0) {
    const take = growUp ? Math.min(rem, capBelow, remDown()) : Math.min(rem, capAbove, remUp());
    if (growUp) growDownAmt += take; else growUpAmt += take;
    rem -= take;
  }
  if (rem > 0) {
    const take = growUp ? Math.min(rem, remUp()) : Math.min(rem, remDown());
    if (growUp) growUpAmt += take; else growDownAmt += take;
    rem -= take;
  }
  if (rem > 0) {
    const take = growUp ? Math.min(rem, remDown()) : Math.min(rem, remUp());
    if (growUp) growDownAmt += take; else growUpAmt += take;
    rem -= take;
  }

  const panelY = anchorY - growUpAmt;

  let shiftUp = growUpAmt;
  for (let i = idx - 1; i >= 0; i--) {
    const t = list[i];
    const r = base[t.id];
    if (!r) continue;
    if (t.decor) {
      const absorb = Math.min(shiftUp, r.alloc || 0);
      const newAlloc = (r.alloc || 0) - absorb;
      const newH = Math.max(0, newAlloc - (r.padGap || 0));
      out[t.id] = Object.assign({}, r, {
        y: r.y - (shiftUp - absorb),
        height: newH,
        alloc: newAlloc,
        hidden: newH <= 0,
      });
      shiftUp -= absorb;
    } else {
      out[t.id] = Object.assign({}, r, { y: r.y - shiftUp });
    }
  }

  let shiftDown = growDownAmt;
  for (let i = idx + 1; i < list.length; i++) {
    const t = list[i];
    const r = base[t.id];
    if (!r) continue;
    if (t.decor) {
      const absorb = Math.min(shiftDown, r.alloc || 0);
      const newAlloc = (r.alloc || 0) - absorb;
      const newH = Math.max(0, newAlloc - (r.padGap || 0));
      out[t.id] = Object.assign({}, r, {
        y: r.y + shiftDown,
        height: newH,
        alloc: newAlloc,
        hidden: newH <= 0,
      });
      shiftDown -= absorb;
    } else {
      out[t.id] = Object.assign({}, r, { y: r.y + shiftDown });
    }
  }

  out[targetId] = hasSub
    ? Object.assign({}, tr, { y: tr.y - growUpAmt, height: tr.height + delta })
    : Object.assign({}, tr, { y: panelY });

  const px = Math.max(tr.x, typeof want.x === "number" ? want.x : tr.x);
  return {
    rects: out,
    panel: { x: px, y: panelY, width: Math.max(tr.width, want.width || 0), height: panelH },
    header: { x: tr.x, y: panelY, width: tr.width, height: anchorH },
    delta,
    growUp: growUpAmt,
    growDown: growDownAmt,
  };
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
