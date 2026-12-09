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

export function nodePos(n, idx, w, h) {
  const cx = w / 2;
  const cy = h / 2;
  const sig = typeof n.signal === "number" ? Math.max(0, Math.min(100, n.signal)) : 50;
  const maxR = Math.min(cx, cy) * 0.78;
  const minR = Math.min(cx, cy) * 0.28;
  const r = maxR - ((sig / 100) * (maxR - minR));
  const deg = hashDeg(n.name, idx);
  const rad = (deg - 90) * Math.PI / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

export function visibleNetworks(list) {
  return Array.isArray(list) ? list.slice(0, 6) : [];
}

export function paintDial(ctx, w, h, col, ditherCol, networks, activeSsid, kind, reteAngle) {
  const cx = w / 2;
  const cy = h / 2;
  const R = Math.min(cx, cy) - 10;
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

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(reteAngle * Math.PI / 180);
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
  ctx.restore();

  const list = visibleNetworks(networks);
  for (let i = 0; i < list.length; i++) {
    const n = list[i];
    const active = !!n.connected || (activeSsid !== "" && n.name === activeSsid);
    if (!active) continue;
    const pos = nodePos(n, i, w, h);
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
  ctx.arc(cx, cy, 15, 0, Math.PI * 2);
  ctx.fillStyle = col.well;
  ctx.fill();
  ctx.strokeStyle = col.frame;
  ctx.lineWidth = 1.4;
  ctx.stroke();

  ctx.strokeStyle = col.accent;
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
