// Pure geometry & Canvas drawing helpers for BluetoothGraph.qml.

export function visibleDevices(devices) {
  return Array.isArray(devices) ? devices.slice(0, 4) : [];
}

export function batTicks(pct) {
  return typeof pct === "number" && pct >= 0 ? Math.round((pct / 100) * 5) : 0;
}

export function slotPos(idx, total, w, h) {
  const padX = 52;
  const padY = 28;
  if (total <= 1) return { x: w / 2, y: padY };
  if (total === 2) return idx === 0 ? { x: padX, y: padY } : { x: w - padX, y: h - padY };
  const corners = [
    { x: padX, y: padY },
    { x: w - padX, y: padY },
    { x: padX, y: h - padY },
    { x: w - padX, y: h - padY },
  ];
  return corners[idx % 4];
}

export function paintEdges(ctx, w, h, col, ditherCol, devices) {
  const cx = w / 2;
  const cy = h / 2;
  ctx.reset();

  ctx.fillStyle = ditherCol;
  for (let gx = 6; gx < w; gx += 8) {
    for (let gy = 6; gy < h; gy += 8) ctx.fillRect(gx, gy, 1, 1);
  }

  const list = visibleDevices(devices);
  for (let i = 0; i < list.length; i++) {
    const d = list[i];
    const p = slotPos(i, list.length, w, h);
    const midX = (cx + p.x) / 2;
    ctx.save();
    ctx.beginPath();
    if (!d.connected) ctx.setLineDash([3, 3]);
    ctx.moveTo(cx, cy);
    ctx.lineTo(midX, cy);
    ctx.lineTo(midX, p.y);
    ctx.lineTo(p.x, p.y);
    ctx.strokeStyle = d.connected ? col.ok : col.inkGhost;
    ctx.lineWidth = d.connected ? 1.6 : 1;
    ctx.stroke();
    ctx.restore();
  }
}
