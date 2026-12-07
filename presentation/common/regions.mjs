// Pure: unified tile layout and collapsible-decor expansion reflow along the bar.

export const COMPONENTS = [
  "clock", "notifications", "taskbar", "workspace", "layout", "volume", "microphone",
  "brightness", "battery", "network", "bluetooth", "storage", "power", "theme", "tray",
  "polkit", "config", "wallpaper",
];

// Allocate length-axis rects for `tiles`: vertical (`x:0, y:pos, width:thickness, height:len`)
// or horizontal (`x:pos, y:0, width:len, height:thickness`). Non-decor tiles take their reported
// length, hidden ones take 0, and `decor` tiles share remaining space by weight before
// collapsing cleanly without leaving double gaps.
export function layoutTiles(tiles, reported, o) {
  const out = {};
  const list = Array.isArray(tiles) ? tiles : [];
  const gap = typeof o.gap === "number" ? o.gap : 0;
  const padding = typeof o.padding === "number" ? o.padding : 0;
  const horizontal = !!o.horizontal;
  const avail = Math.max(0, (o.length || 0) - 2 * padding);

  const makeRect = (id, pos, len, extra) => ({
    id,
    x: horizontal ? pos : 0,
    y: horizontal ? 0 : pos,
    width: horizontal ? len : o.thickness,
    height: horizontal ? o.thickness : len,
    alloc: extra.alloc || 0,
    padGap: extra.padGap || 0,
    decor: !!extra.decor,
    hidden: !!extra.hidden,
  });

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

  let pos = padding;
  for (let i = 0; i < list.length; i++) {
    const t = list[i];
    if (t.decor) {
      const alloc = decorAlloc[t.id] ?? 0;
      const padGap = visModCount > 0 ? gap : (list.slice(i + 1).some((x) => x.decor) ? gap : 0);
      const len = Math.max(0, alloc - padGap);
      out[t.id] = makeRect(t.id, pos, len, { alloc, padGap, decor: true, hidden: len <= 0 });
      pos += alloc;
    } else if (isVisMod(t)) {
      const len = reported[t.id].length;
      out[t.id] = makeRect(t.id, pos, len, { decor: false, hidden: false });
      pos += len + gap;
    } else {
      out[t.id] = makeRect(t.id, pos, 0, { decor: false, hidden: true });
    }
  }
  return out;
}

// Expand `targetId` (or a sub-item within it via `want.subY`/`want.subHeight` or `want.subX`/`want.subWidth`)
// along the bar axis. Collapses reachable `decor` tiles on primary side first, then opposite side,
// and shifts non-decor tiles only once all usable decor space is exhausted.
export function expandTiles(tiles, base, targetId, want, o) {
  const list = Array.isArray(tiles) ? tiles : [];
  const out = {};
  for (const k of Object.keys(base || {})) out[k] = Object.assign({}, base[k]);
  const padding = typeof o.padding === "number" ? o.padding : 0;
  const length = o.length || 0;
  const avail = Math.max(0, length - 2 * padding);
  const horizontal = !!o.horizontal;
  const posK = horizontal ? "x" : "y";
  const lenK = horizontal ? "width" : "height";
  const crossPosK = horizontal ? "y" : "x";
  const crossLenK = horizontal ? "height" : "width";

  const makeBox = (pos, crossPos, len, crossLen) => ({
    x: horizontal ? pos : crossPos,
    y: horizontal ? crossPos : pos,
    width: horizontal ? len : crossLen,
    height: horizontal ? crossLen : len,
  });

  const wantMainLen = horizontal ? want.width : want.height;
  const wantCrossPos = horizontal ? want.y : want.x;
  const wantCrossLen = horizontal ? want.height : want.width;

  const idx = list.findIndex((t) => t.id === targetId);
  const tr = idx >= 0 ? base[targetId] : null;
  if (!tr) {
    const mainLen = Math.max(0, Math.min(wantMainLen || 0, avail));
    const crossP = typeof wantCrossPos === "number" ? wantCrossPos : 0;
    const crossL = Math.max(0, wantCrossLen || 0);
    return {
      rects: out,
      panel: makeBox(padding, crossP, mainLen, crossL),
      header: null, delta: 0, growUp: 0, growDown: 0,
    };
  }

  const subPos = horizontal ? want.subX : want.subY;
  const subLen = horizontal ? want.subWidth : want.subHeight;
  const hasSub = typeof subPos === "number" && typeof subLen === "number";
  const anchorPos = hasSub ? tr[posK] + subPos : tr[posK];
  const anchorLen = hasSub ? subLen : tr[lenK];
  const panelMainLen = Math.max(anchorLen, Math.min(wantMainLen || anchorLen, avail));
  const delta = Math.max(0, panelMainLen - anchorLen);

  let capBefore = 0;
  let capAfter = 0;
  for (let i = 0; i < list.length; i++) {
    const r = base[list[i].id];
    if (!list[i].decor || !r) continue;
    if (i < idx) capBefore += r.alloc || 0;
    else if (i > idx) capAfter += r.alloc || 0;
  }

  const growBefore = capBefore > 0 && capAfter === 0 ? true
    : capAfter > 0 && capBefore === 0 ? false
    : (anchorPos + anchorLen / 2) > (length / 2);

  const maxPanelBefore = Math.max(0, anchorPos - padding);
  const maxPanelAfter = Math.max(0, (length - padding) - (anchorPos + anchorLen));
  let growBeforeAmt = 0;
  let growAfterAmt = 0;
  let rem = delta;
  const remBefore = () => Math.max(0, maxPanelBefore - growBeforeAmt);
  const remAfter = () => Math.max(0, maxPanelAfter - growAfterAmt);

  if (rem > 0) {
    const take = growBefore ? Math.min(rem, capBefore, remBefore()) : Math.min(rem, capAfter, remAfter());
    if (growBefore) growBeforeAmt += take; else growAfterAmt += take;
    rem -= take;
  }
  if (rem > 0) {
    const take = growBefore ? Math.min(rem, capAfter, remAfter()) : Math.min(rem, capBefore, remBefore());
    if (growBefore) growAfterAmt += take; else growBeforeAmt += take;
    rem -= take;
  }
  if (rem > 0) {
    const take = growBefore ? Math.min(rem, remBefore()) : Math.min(rem, remAfter());
    if (growBefore) growBeforeAmt += take; else growAfterAmt += take;
    rem -= take;
  }
  if (rem > 0) {
    const take = growBefore ? Math.min(rem, remAfter()) : Math.min(rem, remBefore());
    if (growBefore) growAfterAmt += take; else growBeforeAmt += take;
    rem -= take;
  }

  const panelPos = anchorPos - growBeforeAmt;

  let shiftBefore = growBeforeAmt;
  for (let i = idx - 1; i >= 0; i--) {
    const t = list[i];
    const r = base[t.id];
    if (!r) continue;
    if (t.decor) {
      const absorb = Math.min(shiftBefore, r.alloc || 0);
      const newAlloc = (r.alloc || 0) - absorb;
      const newL = Math.max(0, newAlloc - (r.padGap || 0));
      const upd = { alloc: newAlloc, hidden: newL <= 0 };
      upd[posK] = r[posK] - (shiftBefore - absorb);
      upd[lenK] = newL;
      out[t.id] = Object.assign({}, r, upd);
      shiftBefore -= absorb;
    } else {
      const upd = {};
      upd[posK] = r[posK] - shiftBefore;
      out[t.id] = Object.assign({}, r, upd);
    }
  }

  let shiftAfter = growAfterAmt;
  for (let i = idx + 1; i < list.length; i++) {
    const t = list[i];
    const r = base[t.id];
    if (!r) continue;
    if (t.decor) {
      const absorb = Math.min(shiftAfter, r.alloc || 0);
      const newAlloc = (r.alloc || 0) - absorb;
      const newL = Math.max(0, newAlloc - (r.padGap || 0));
      const upd = { alloc: newAlloc, hidden: newL <= 0 };
      upd[posK] = r[posK] + shiftAfter;
      upd[lenK] = newL;
      out[t.id] = Object.assign({}, r, upd);
      shiftAfter -= absorb;
    } else {
      const upd = {};
      upd[posK] = r[posK] + shiftAfter;
      out[t.id] = Object.assign({}, r, upd);
    }
  }

  const targetUpd = {};
  if (hasSub) {
    targetUpd[posK] = tr[posK] - growBeforeAmt;
    targetUpd[lenK] = tr[lenK] + delta;
  } else {
    targetUpd[posK] = panelPos;
  }
  out[targetId] = Object.assign({}, tr, targetUpd);

  const pCrossPos = Math.max(tr[crossPosK], typeof wantCrossPos === "number" ? wantCrossPos : tr[crossPosK]);
  const pCrossLen = Math.max(tr[crossLenK], wantCrossLen || 0);
  return {
    rects: out,
    panel: makeBox(panelPos, pCrossPos, panelMainLen, pCrossLen),
    header: makeBox(panelPos, tr[crossPosK], anchorLen, tr[crossLenK]),
    delta,
    growUp: growBeforeAmt,
    growDown: growAfterAmt,
  };
}

// An edge-relative rect placed in a window (windowWidth x windowHeight) on the given edge
// (left/top: as is; right mirrors x; bottom mirrors y).
export function onEdge(r, edge, windowWidth, windowHeight = 0) {
  if (edge === "right") return Object.assign({}, r, { x: windowWidth - r.x - r.width });
  if (edge === "bottom") return Object.assign({}, r, { y: windowHeight - r.y - r.height });
  return Object.assign({}, r);
}

// Between two rects (t 0..1), rounded to whole pixels.
export function lerpRect(a, b, t) {
  const f = (k) => Math.round(a[k] + (b[k] - a[k]) * t);
  return Object.assign({}, b, { x: f("x"), y: f("y"), width: f("width"), height: f("height") });
}
