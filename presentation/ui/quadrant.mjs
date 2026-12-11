// Pure geometry and Canvas drawing for Quadrant.qml: a quarter circle with its corner at the bottom
// left. Two scales from 0 (along the foot) to 100 (upright): the limb for sound, an inner arc for the
// microphone, each with an arm that the QML turns.

export function radii(size) {
  const m = Math.round(size * 0.07), limb = size - m - m;
  return { m, limb, inner: limb * 0.62 };
}
// An arm's turn in degrees (Qt's, clockwise) from lying along the foot.
export function turn(percent) { return -Math.max(0, Math.min(100, percent)) * 0.9; }

export function percentAt(x, y, size) {
  const { m } = radii(size);
  const a = Math.atan2(size - m - y, x - m) * 180 / Math.PI;   // 0 along the foot, 90 upright
  return a < -90 ? 100 : Math.round(Math.max(0, Math.min(90, a)) / 0.9);
}
// Which scale a point belongs to: "" at the corner, where every angle is close, and off the plate.
export function bandAt(x, y, size) {
  const r = radii(size), d = Math.hypot(x - r.m, size - r.m - y);
  if (d < r.inner * 0.25 || d > r.limb + r.m || x < 0 || y > size) return "";
  return d > (r.limb + r.inner) / 2 ? "volume" : "microphone";
}
// Where the limb's number for `percent` goes (its centre): outside it, clear of the arms.
export function numberAt(percent, size) {
  const r = radii(size), a = percent * 0.9 * Math.PI / 180, d = r.limb + r.m / 2;
  return { x: r.m + Math.cos(a) * d, y: size - r.m - Math.sin(a) * d };
}

export function paintScale(ctx, size, col) {
  const r = radii(size);
  ctx.reset();
  ctx.translate(r.m, size - r.m);
  const sector = (rad) => { ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, rad, -Math.PI / 2, 0); ctx.closePath(); };
  sector(r.limb);
  ctx.fillStyle = col.recess;
  ctx.fill();
  sector(r.inner);
  ctx.fillStyle = col.surface;
  ctx.fill();
  const tick = (p, from, to, c) => {
    const a = -p * 0.9 * Math.PI / 180;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * from, Math.sin(a) * from);
    ctx.lineTo(Math.cos(a) * to, Math.sin(a) * to);
    ctx.strokeStyle = c;
    ctx.lineWidth = 1;
    ctx.stroke();
  };
  for (let p = 0; p <= 100; p += 2) {
    const ten = p % 10 === 0;
    tick(p, r.limb - (ten ? 12 : 6), r.limb, ten ? col.inkMuted : col.frame);
    if (p % 4 === 0) tick(p, r.inner - (p % 20 === 0 ? 10 : 5), r.inner, p % 20 === 0 ? col.inkMuted : col.frame);
  }
  // The hour lines an old quadrant carries, only for the eye.
  ctx.setLineDash([2, 4]);
  for (const k of [0.3, 0.44]) {
    ctx.beginPath();
    ctx.arc(0, 0, r.limb * k, -Math.PI / 2, 0);
    ctx.strokeStyle = col.line;
    ctx.stroke();
  }
  ctx.setLineDash([]);
  sector(r.inner);
  ctx.strokeStyle = col.frame;
  ctx.stroke();
  sector(r.limb);
  ctx.lineWidth = 1.6;
  ctx.stroke();
}
