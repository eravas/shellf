import { test } from "node:test";
import assert from "node:assert/strict";
import { clampRadii, paintPattern } from "../../presentation/ui/patterns.mjs";

function mockCtx() {
  const ops = [];
  return {
    ops,
    clearRect: (...a) => ops.push(["clearRect", ...a]),
    save: () => ops.push(["save"]),
    restore: () => ops.push(["restore"]),
    beginPath: () => ops.push(["beginPath"]),
    closePath: () => ops.push(["closePath"]),
    moveTo: () => {},
    lineTo: () => {},
    arcTo: () => {},
    arc: (...a) => ops.push(["arc", ...a]),
    clip: () => ops.push(["clip"]),
    fill: () => ops.push(["fill"]),
    stroke: () => ops.push(["stroke"]),
    fillRect: (...a) => ops.push(["fillRect", ...a]),
    translate: () => {},
    rotate: () => {},
  };
}

test("clampRadii bounds corner radii to half of min dimension", () => {
  assert.deepEqual(clampRadii(10, 20, { tl: 8, tr: -2, br: 4, bl: NaN }), { tl: 5, tr: 0, br: 4, bl: 0 });
});

test("paintPattern: none clears only; dots/stripes/checker/dashed/corners/plusCorners draw clipped", () => {
  let ctx = mockCtx();
  paintPattern(ctx, 40, 40, { tl: 4, tr: 4, br: 4, bl: 4 }, { kind: "none" }, "#000000");
  assert.deepEqual(ctx.ops, [["clearRect", 0, 0, 40, 40]]);

  for (const spec of [
    { kind: "dots", period: 10, radius: 1.5, alpha: 0.5 },
    { kind: "stripes", angle: 45, period: 8, width: 2, alpha: 0.4 },
    { kind: "stripes", angle: 0, period: 4, width: 1, alpha: 0.4 },
    { kind: "checker", cell: 4, alpha: 0.3 },
    { kind: "dashed", dash: 3, gap: 2, width: 1, alpha: 0.8 },
    { kind: "corners", length: 6, width: 1.5, inset: 3, alpha: 0.9 },
    { kind: "plusCorners", size: 7, width: 1, inset: 4, alpha: 0.8 },
  ]) {
    ctx = mockCtx();
    paintPattern(ctx, 40, 40, { tl: 4, tr: 4, br: 4, bl: 4 }, spec, "#ff5a1f");
    assert.ok(ctx.ops.some((op) => op[0] === "clip"), `${spec.kind} clips`);
    assert.ok(ctx.ops.some((op) => op[0] === "fill" || op[0] === "stroke" || op[0] === "fillRect"), `${spec.kind} draws`);
    assert.equal(ctx.ops.at(-1)[0], "restore", `${spec.kind} restores`);
  }
});
