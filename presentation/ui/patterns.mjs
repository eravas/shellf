// Pure Canvas 2D pattern renderer for SurfaceFill.qml (no Qt.*, no object spread).
// Every element that accepts a colour can also accept a pattern spec:
//   none | dots | stripes | checker | dashed | corners | plusCorners

export function clampRadii(w, h, radii) {
  const maxR = Math.max(0, Math.min(w, h) / 2);
  const r = radii || {};
  const clamp = (v) => Math.max(0, Math.min(maxR, typeof v === "number" && Number.isFinite(v) ? v : 0));
  return { tl: clamp(r.tl), tr: clamp(r.tr), br: clamp(r.br), bl: clamp(r.bl) };
}

export function traceRoundedRect(ctx, x, y, w, h, radii) {
  const r = clampRadii(w, h, radii);
  ctx.beginPath();
  ctx.moveTo(x + r.tl, y);
  ctx.lineTo(x + w - r.tr, y);
  if (r.tr > 0) ctx.arcTo(x + w, y, x + w, y + r.tr, r.tr);
  else ctx.lineTo(x + w, y);
  ctx.lineTo(x + w, y + h - r.br);
  if (r.br > 0) ctx.arcTo(x + w, y + h, x + w - r.br, y + h, r.br);
  else ctx.lineTo(x + w, y + h);
  ctx.lineTo(x + r.bl, y + h);
  if (r.bl > 0) ctx.arcTo(x, y + h, x, y + h - r.bl, r.bl);
  else ctx.lineTo(x, y + h);
  ctx.lineTo(x, y + r.tl);
  if (r.tl > 0) ctx.arcTo(x, y, x + r.tl, y, r.tl);
  else ctx.lineTo(x, y);
  ctx.closePath();
}

function drawDashedRun(ctx, x0, y0, x1, y1, dash, gap) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy);
  if (len <= 0 || dash <= 0) return;
  const ux = dx / len;
  const uy = dy / len;
  let pos = 0;
  while (pos < len) {
    const end = Math.min(len, pos + dash);
    ctx.beginPath();
    ctx.moveTo(x0 + ux * pos, y0 + uy * pos);
    ctx.lineTo(x0 + ux * end, y0 + uy * end);
    ctx.stroke();
    pos += dash + Math.max(1, gap);
  }
}

export function paintPattern(ctx, w, h, radii, spec, color) {
  if (!ctx || !(w > 0) || !(h > 0)) return;
  ctx.clearRect(0, 0, w, h);
  if (!spec || spec.kind === "none" || !color) return;

  const alpha = typeof spec.alpha === "number" ? Math.max(0, Math.min(1, spec.alpha)) : 1;
  ctx.save();
  traceRoundedRect(ctx, 0, 0, w, h, radii);
  ctx.clip();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.strokeStyle = color;

  if (spec.kind === "dots") {
    const period = Math.max(2, spec.period || 6);
    const radius = Math.max(0.4, spec.radius || 1.1);
    for (let y = period / 2; y < h + period; y += period) {
      for (let x = period / 2; x < w + period; x += period) {
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (spec.kind === "stripes") {
    const period = Math.max(2, spec.period || 8);
    const lw = Math.max(0.5, spec.width || 2);
    const angleDeg = typeof spec.angle === "number" ? spec.angle : 45;
    if (angleDeg === 0) {
      for (let y = 0; y < h; y += period) ctx.fillRect(0, y, w, lw);
    } else {
      const diag = Math.ceil(Math.hypot(w, h));
      ctx.save();
      ctx.translate(w / 2, h / 2);
      ctx.rotate((angleDeg * Math.PI) / 180);
      for (let p = -diag; p <= diag; p += period) {
        ctx.fillRect(-diag, p - lw / 2, diag * 2, lw);
      }
      ctx.restore();
    }
  } else if (spec.kind === "checker") {
    const cell = Math.max(1, spec.cell || 3);
    const cols = Math.ceil(w / cell);
    const rows = Math.ceil(h / cell);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if ((r + c) % 2 === 0) ctx.fillRect(c * cell, r * cell, cell, cell);
      }
    }
  } else if (spec.kind === "dashed") {
    const lw = Math.max(0.5, spec.width || 1);
    const dash = Math.max(1, spec.dash || 3);
    const gap = Math.max(1, spec.gap || 2);
    const half = lw / 2;
    const r = clampRadii(w - lw, h - lw, radii);
    ctx.lineWidth = lw;
    ctx.lineCap = "butt";
    // Straight segments
    drawDashedRun(ctx, half + r.tl, half, w - half - r.tr, half, dash, gap);
    drawDashedRun(ctx, w - half, half + r.tr, w - half, h - half - r.br, dash, gap);
    drawDashedRun(ctx, w - half - r.br, h - half, half + r.bl, h - half, dash, gap);
    drawDashedRun(ctx, half, h - half - r.bl, half, half + r.tl, dash, gap);
    // Corner arcs
    const arcCorner = (cx, cy, cr, a0, a1) => {
      if (cr <= 0) return;
      ctx.beginPath();
      ctx.arc(cx, cy, cr, a0, a1);
      ctx.stroke();
    };
    arcCorner(half + r.tl, half + r.tl, r.tl, Math.PI, Math.PI * 1.5);
    arcCorner(w - half - r.tr, half + r.tr, r.tr, -Math.PI * 0.5, 0);
    arcCorner(w - half - r.br, h - half - r.br, r.br, 0, Math.PI * 0.5);
    arcCorner(half + r.bl, h - half - r.bl, r.bl, Math.PI * 0.5, Math.PI);
  } else if (spec.kind === "corners") {
    const len = Math.max(2, spec.length || 6);
    const lw = Math.max(0.5, spec.width || 1.5);
    const inset = Math.max(0, spec.inset ?? 4);
    const which = spec.which || "all";
    if (which === "all" || which === "topLeft") {
      ctx.fillRect(inset, inset, len, lw);
      ctx.fillRect(inset, inset, lw, len);
    }
    if (which === "all" || which === "topRight") {
      ctx.fillRect(w - inset - len, inset, len, lw);
      ctx.fillRect(w - inset - lw, inset, lw, len);
    }
    if (which === "all" || which === "bottomLeft") {
      ctx.fillRect(inset, h - inset - lw, len, lw);
      ctx.fillRect(inset, h - inset - len, lw, len);
    }
    if (which === "all" || which === "bottomRight") {
      ctx.fillRect(w - inset - len, h - inset - lw, len, lw);
      ctx.fillRect(w - inset - lw, h - inset - len, lw, len);
    }
  } else if (spec.kind === "plusCorners") {
    const size = Math.max(3, spec.size || 7);
    const lw = Math.max(0.5, spec.width || 1);
    const inset = Math.max(0, spec.inset ?? 4);
    const half = size / 2;
    const drawPlus = (cx, cy) => {
      ctx.fillRect(cx - half, cy - lw / 2, size, lw);
      ctx.fillRect(cx - lw / 2, cy - half, lw, size);
    };
    const off = inset + half;
    if (w >= off * 2 && h >= off * 2) {
      drawPlus(off, off);
      drawPlus(w - off, off);
      drawPlus(off, h - off);
      drawPlus(w - off, h - off);
    }
  }

  ctx.restore();
}
