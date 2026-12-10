// Pure geometry & Canvas drawing helpers for BluetoothVolvelle.qml: a manuscript volvelle. A
// fixed outer ring with one sector per device; on it a turning disc with a pointer at the
// chosen sector and a window, opposite the pointer, onto that device's battery; a rivet.

const MAX = 8;     // sectors whose names still fit
const TAU = Math.PI * 2;

// Up to eight devices (connected ones first if there are more), by name: BlueZ lists them in no
// particular order, and a device should keep its place on the ring.
export function visibleDevices(devices) {
  const key = (d) => String(d.name ?? "").toLowerCase() + "\n" + d.address;
  const list = (Array.isArray(devices) ? devices.slice() : []).sort((a, b) => (key(a) < key(b) ? -1 : 1));
  if (list.length <= MAX) return list;
  const keep = list.filter((d) => d.connected).concat(list.filter((d) => !d.connected)).slice(0, MAX);
  return list.filter((d) => keep.includes(d));
}

// The plate's radii for a `size` square: ring, disc, rivet; the battery window's centre (from
// the middle) and radius, which clears both the rivet and the disc's edge.
export function radii(size) {
  const ring = size / 2 - 8;
  const disc = ring * 0.58;
  const rivet = Math.round(ring * 0.14);
  const win = (disc - rivet - 10) / 2;
  return { ring, disc, rivet, win, winAt: rivet + 5 + win, tab: (ring - disc) * 0.25 };
}

// A sector's middle in degrees, clockwise from the top.
export function sectorDeg(idx, count) { return count > 0 ? (idx * 360) / count : 0; }

// Turning from `from` (any number of turns) to sector angle `to`, the short way round.
export function turnTo(from, to) {
  const d = (((to - from) % 360) + 540) % 360 - 180;
  return from + d;
}

// Where a sector's name goes (the middle of the line, `h` high) and how wide it may be: within
// the ring, off the disc and the pointer, and inside the sector.
export function labelAt(idx, count, size, h) {
  const r = radii(size), pad = 2;
  const at = (r.disc + r.tab + r.ring) / 2;
  const a = (sectorDeg(idx, count) - 90) * Math.PI / 180;
  const dx = at * Math.cos(a), dy = at * Math.sin(a);
  const far = Math.abs(dy) + h / 2;                              // the line's edge nearest the ring
  const near = Math.max(0, Math.abs(dy) - h / 2);                // and nearest the disc
  const toRing = Math.sqrt(Math.max(0, r.ring * r.ring - far * far)) - Math.abs(dx);
  const inner = r.disc + r.tab;
  const toDisc = near >= inner ? Infinity : Math.abs(dx) - Math.sqrt(inner * inner - near * near);
  const chord = count > 2 ? at * Math.sin(Math.PI / count) : Infinity;
  return { x: size / 2 + dx, y: size / 2 + dy, width: Math.max(0, 2 * (Math.min(toRing, toDisc, chord) - pad)) };
}

// The sector under a point, "disc" inside the disc, -1 outside the ring.
export function sectorAt(x, y, count, size) {
  const dx = x - size / 2, dy = y - size / 2;
  const d = Math.hypot(dx, dy), r = radii(size);
  if (d <= r.disc) return "disc";
  if (d > r.ring || count <= 0) return -1;
  const deg = (Math.atan2(dx, -dy) * 180 / Math.PI + 360 + 180 / count) % 360;
  return Math.floor(deg / (360 / count)) % count;
}

function circle(ctx, x, y, r) { ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); }

// The fixed ring: its sectors, the chosen one sunk into `well`.
export function paintRing(ctx, size, col, count, chosen) {
  const c = size / 2, r = radii(size);
  const rad = (deg) => (deg - 90) * Math.PI / 180;
  ctx.reset();
  circle(ctx, c, c, r.ring);
  ctx.fillStyle = col.recess;
  ctx.fill();
  if (count > 0 && chosen >= 0) {
    const mid = sectorDeg(chosen, count), half = 180 / count;
    ctx.beginPath();
    ctx.moveTo(c, c);
    ctx.arc(c, c, r.ring, rad(mid - half), rad(mid + half));
    ctx.closePath();
    ctx.fillStyle = col.well;
    ctx.fill();
  }
  for (let i = 0; i < 48; i++) {
    const a = rad(i * 7.5), major = i % 12 === 0;
    ctx.beginPath();
    ctx.moveTo(c + Math.cos(a) * (r.ring - (major ? 6 : 3)), c + Math.sin(a) * (r.ring - (major ? 6 : 3)));
    ctx.lineTo(c + Math.cos(a) * r.ring, c + Math.sin(a) * r.ring);
    ctx.strokeStyle = major ? col.inkMuted : col.frame;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  // Nothing paired: the sectors the plate has room for, dotted, waiting for a name.
  for (let i = 0; count === 0 && i < MAX; i++) {
    const a = rad((i + 0.5) * 360 / MAX);
    ctx.beginPath();
    ctx.moveTo(c + Math.cos(a) * r.disc, c + Math.sin(a) * r.disc);
    ctx.lineTo(c + Math.cos(a) * r.ring, c + Math.sin(a) * r.ring);
    ctx.setLineDash([1, 4]);
    ctx.strokeStyle = col.frame;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.setLineDash([]);
  }
  for (let i = 0; count > 1 && i < count; i++) {
    const a = rad(sectorDeg(i, count) - 180 / count);
    ctx.beginPath();
    ctx.moveTo(c + Math.cos(a) * r.disc, c + Math.sin(a) * r.disc);
    ctx.lineTo(c + Math.cos(a) * r.ring, c + Math.sin(a) * r.ring);
    ctx.strokeStyle = col.frame;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  circle(ctx, c, c, r.ring);
  ctx.strokeStyle = col.frame;
  ctx.lineWidth = 1.6;
  ctx.stroke();
}

// The turning disc, drawn pointing up; BluetoothVolvelle.qml rotates it as a texture.
// battery: 0 to 100, or null when the device doesn't tell.
export function paintDisc(ctx, size, col, connected, battery) {
  const r = radii(size);
  ctx.reset();
  ctx.translate(size / 2, size / 2);
  ctx.beginPath();
  ctx.moveTo(-9, -r.disc + 3);
  ctx.lineTo(0, -r.disc - r.tab);
  ctx.lineTo(9, -r.disc + 3);
  ctx.closePath();
  ctx.fillStyle = connected ? col.accent : col.inkGhost;
  ctx.fill();
  circle(ctx, 0, 0, r.disc);
  ctx.fillStyle = col.surface;
  ctx.fill();
  ctx.strokeStyle = col.frame;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  circle(ctx, 0, 0, r.disc - 5);
  ctx.setLineDash([2, 3]);
  ctx.strokeStyle = col.line;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.setLineDash([]);
  circle(ctx, 0, -(r.disc + r.rivet) / 2, 3);
  ctx.fillStyle = connected ? col.accent : col.inkGhost;
  ctx.fill();
  circle(ctx, 0, r.winAt, r.win);
  ctx.fillStyle = col.well;
  ctx.fill();
  ctx.strokeStyle = connected ? col.ok : col.frame;
  ctx.lineWidth = 1.4;
  ctx.stroke();
  if (typeof battery === "number") {
    ctx.beginPath();
    ctx.arc(0, r.winAt, r.win - 3.5, -Math.PI / 2, -Math.PI / 2 + TAU * Math.max(0.03, Math.min(1, battery / 100)));
    ctx.strokeStyle = connected ? col.ok : col.inkGhost;
    ctx.lineWidth = 2;
    ctx.stroke();
  }
}
