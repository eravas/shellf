// Pure geometry & Canvas drawing helpers for Astrolabe.qml.

export function hashDeg(name, idx) {
  let h = 2166136261;
  const s = String(name || idx);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = (h * 16777619) >>> 0;
  }
  return h % 360;
}

const RIM = 14;        // from the plate's edge to the outer ring: the cardinal letters sit there
const HUB = 15;        // hub radius
const STAR = 8;        // half a star's box, with a little air
const GAP = 2;         // clear pixels kept between labels
const EDGE = 4;        // clear pixels to the plate's border
const LABEL_MAX = 0.4; // a label's longest, as a share of the plate (longer names are elided)

export function visibleNetworks(list) {
  return Array.isArray(list) ? list.slice(0, 6) : [];
}

// N, E, S, W outside the ring: { text, x, y } of each letter's centre, `size` its box.
export function cardinals(w, h) {
  const m = RIM / 2;
  return [{ text: "N", x: w / 2, y: m }, { text: "E", x: w - m, y: h / 2 }, { text: "S", x: w / 2, y: h - m }, { text: "W", x: m, y: h / 2 }];
}

const hit = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const grow = (r, m) => ({ x: r.x - m, y: r.y - m, width: r.width + 2 * m, height: r.height + 2 * m });

// Where each network's star and label go: [{ net, active, x, y, label: {x, y, width, height} }].
// Signal sets the radius (strong = near the hub), the name's hash the angle. A star whose label
// would touch another label, a star, the hub or the border moves on round its ring (then to other
// rings) until it fits, so labels never overlap. Placed active first, then by name, so a
// reordered scan doesn't move them. One that fits nowhere is left out (nmtui lists them all).
//   measure(name) → text width; labelH: text height
export function layout(list, activeSsid, w, h, measure, labelH) {
  const cx = w / 2, cy = h / 2, half = Math.min(cx, cy);
  const maxR = half * 0.78, minR = half * 0.32;
  const nets = visibleNetworks(list).map((net, i) => ({
    net, i, active: !!net.connected || (activeSsid !== "" && net.name === activeSsid),
  }));
  const key = (n) => String(n.net.name ?? "");
  nets.sort((a, b) => (b.active - a.active) || (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : a.i - b.i));

  const labels = [];
  // What a label may not touch: the hub, the cardinal letters, then each star placed.
  const stars = [{ x: cx - HUB, y: cy - HUB, width: 2 * HUB, height: 2 * HUB }]
    .concat(cardinals(w, h).map((c) => ({ x: c.x - RIM / 2, y: c.y - RIM / 2, width: RIM, height: RIM })));
  const out = [];
  for (const n of nets) {
    const lw = Math.min(Math.ceil(measure(key(n))), Math.floor(w * LABEL_MAX));
    const sig = typeof n.net.signal === "number" ? Math.max(0, Math.min(100, n.net.signal)) : 50;
    const want = maxR - (Math.round(sig / 10) / 10) * (maxR - minR);
    const radii = [want];
    for (let d = 8; d < maxR - minR; d += 8) for (const r of [want + d, want - d]) if (r >= minR && r <= maxR) radii.push(r);
    const spot = place(radii, hashDeg(n.net.name, n.i), lw);
    if (!spot) continue;
    labels.push(spot.label);
    stars.push(spot.star);
    out.push({ net: n.net, active: n.active, x: spot.x, y: spot.y, label: spot.label });
  }
  return out;

  function place(radii, deg0, lw) {
    for (const r of radii) {
      for (let k = 0; k < 36; k++) {
        const deg = deg0 + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 10;
        const rad = (deg - 90) * Math.PI / 180;
        const x = Math.round(cx + r * Math.cos(rad)), y = Math.round(cy + r * Math.sin(rad));
        const star = { x: x - STAR, y: y - STAR, width: 2 * STAR, height: 2 * STAR };
        if (labels.some((l) => hit(star, l)) || stars.some((o) => hit(star, o))) continue;
        const mid = y - Math.round(labelH / 2), left = x - Math.round(lw / 2);
        for (const at of [{ x: x + STAR, y: mid }, { x: x - STAR - lw, y: mid }, { x: left, y: y + STAR }, { x: left, y: y - STAR - labelH }]) {
          const label = { x: at.x, y: at.y, width: lw, height: labelH };
          if (label.x < EDGE || label.y < EDGE || label.x + lw > w - EDGE || label.y + labelH > h - EDGE) continue;
          if (labels.some((l) => hit(grow(label, GAP), l)) || stars.some((o) => hit(label, o))) continue;
          return { x, y, star, label };
        }
      }
    }
    return null;
  }
}

// The stars in keyboard order: clockwise from the top.
export function clockwise(placed, w, h) {
  const turn = (p) => (Math.atan2(p.x - w / 2, h / 2 - p.y) + 2 * Math.PI) % (2 * Math.PI);
  return placed.slice().sort((a, b) => turn(a) - turn(b));
}

export function paintDial(ctx, w, h, col, ditherCol, placed, kind) {
  const cx = w / 2;
  const cy = h / 2;
  const R = Math.min(cx, cy) - RIM;
  ctx.reset();

  ctx.fillStyle = ditherCol;
  for (let gx = 6; gx < w; gx += 8) {
    for (let gy = 6; gy < h; gy += 8) ctx.fillRect(gx, gy, 1, 1);
  }

  const ring = (r, color, lw, dash) => {
    ctx.save();
    ctx.beginPath();
    if (dash) ctx.setLineDash(dash);
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = color;
    ctx.lineWidth = lw;
    ctx.stroke();
    ctx.restore();
  };
  ring(R, col.frame, 1.4, null);
  ring(R * 0.9, col.line, 1, null);
  ring(R * 0.66, col.line, 1, [3, 4]);
  ring(R * 0.40, col.line, 1, null);

  ctx.strokeStyle = col.line;
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(cx - R, cy); ctx.lineTo(cx + R, cy);
  ctx.moveTo(cx, cy - R); ctx.lineTo(cx, cy + R);
  ctx.stroke();

  for (let d = 0; d < 360; d += 15) {
    const rad = (d - 90) * Math.PI / 180;
    const r1 = d % 45 === 0 ? R * 0.90 : R * 0.94;
    ctx.beginPath();
    ctx.moveTo(cx + r1 * Math.cos(rad), cy + r1 * Math.sin(rad));
    ctx.lineTo(cx + R * Math.cos(rad), cy + R * Math.sin(rad));
    ctx.strokeStyle = col.frame;
    ctx.lineWidth = d % 90 === 0 ? 1.5 : 1;
    ctx.stroke();
  }

  for (const pos of placed) {
    if (!pos.active) continue;
    ctx.save();
    ctx.beginPath();
    ctx.setLineDash([2, 3]);
    ctx.moveTo(cx, cy);
    ctx.lineTo(pos.x, pos.y);
    ctx.strokeStyle = col.accent;
    ctx.lineWidth = 1.1;
    ctx.stroke();
    ctx.restore();
  }

  ctx.beginPath();
  ctx.arc(cx, cy, HUB, 0, Math.PI * 2);
  ctx.fillStyle = col.well;
  ctx.fill();
  ctx.strokeStyle = kind === "wired" ? col.info : col.frame;
  ctx.lineWidth = 1.4;
  ctx.stroke();

  ctx.strokeStyle = kind === "wired" ? col.info : col.accent;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  if (kind === "wired") {
    ctx.moveTo(cx, cy + 6); ctx.lineTo(cx - 6, cy - 5); ctx.lineTo(cx + 6, cy - 5); ctx.closePath();
    ctx.moveTo(cx - 4.5, cy + 1); ctx.lineTo(cx + 4.5, cy + 1);
  } else {
    ctx.moveTo(cx, cy - 6); ctx.lineTo(cx - 6, cy + 5); ctx.lineTo(cx + 6, cy + 5); ctx.closePath();
    ctx.moveTo(cx - 4.5, cy - 1); ctx.lineTo(cx + 4.5, cy - 1);
  }
  ctx.stroke();
}

// The rete: an off-centre ecliptic ring and a pointer. Drawn once, on its own Canvas, which
// Astrolabe.qml turns as a texture: the orbit repaints nothing.
export function paintRete(ctx, w, h, col) {
  const R = Math.min(w, h) / 2 - RIM;
  ctx.reset();
  ctx.translate(w / 2, h / 2);
  ctx.beginPath();
  ctx.setLineDash([1.5, 3.5]);
  ctx.arc(0, -R * 0.11, R * 0.56, 0, Math.PI * 2);
  ctx.strokeStyle = col.inkGhost;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.moveTo(0, -R * 0.84);
  ctx.lineTo(-3, -R * 0.76);
  ctx.lineTo(3, -R * 0.76);
  ctx.closePath();
  ctx.fillStyle = col.accent;
  ctx.fill();
}

export function paintRibbon(ctx, w, h, fillCol, strokeCol) {
  const notch = 22;
  ctx.reset();
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(w, 0);
  ctx.lineTo(w, h);
  ctx.lineTo(w / 2, h - notch);
  ctx.lineTo(0, h);
  ctx.closePath();
  ctx.fillStyle = fillCol;
  ctx.fill();
  ctx.strokeStyle = strokeCol;
  ctx.lineWidth = 1.5;
  ctx.stroke();
}
